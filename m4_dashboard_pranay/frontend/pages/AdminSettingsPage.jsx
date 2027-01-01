import { Plus, Save, SlidersHorizontal, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api, { getErrorMessage, getFieldErrors } from '@m1/api/client';
import { Badge, Button, DataSourceBadge, DataTable, EmptyState, FormField, Input, Modal, PageHeader, Select, Tooltip } from '@m2/components/ui';
import { getSettings, SPRINT } from '../services/dashboardService';

const FIELDS = [
  { key: 'expiry_warning_days', label: 'Expiry warning (days)', hint: 'Batches expiring within this window raise an alert', step: 1 },
  { key: 'max_cover_days', label: 'Max days of cover', hint: 'Above this a drug is marked overstock', step: 1 },
  { key: 'review_days', label: 'Review period R (days)', hint: 'Used in the reorder quantity formula', step: 1 },
  { key: 'z_value', label: 'Service level Z', hint: '1.65 ≈ 95% service level', step: 0.01 },
  { key: 'anomaly_limit', label: 'Anomaly z-limit', hint: '|z| at or above this flags a spike or drop', step: 0.1 },
];
const ROLE_TONE = { admin: 'purple', pharmacist: 'blue', supplier: 'green' };
const TABS = [{ v: 'thresholds', l: 'Thresholds', i: SlidersHorizontal }, { v: 'users', l: 'Users', i: Users }];
const CREATE_ROLES = [
  { value: 'pharmacist', label: 'Pharmacist' },
  { value: 'supplier', label: 'Supplier' },
  { value: 'admin', label: 'Admin' },
];
const BLANK_USER = { name: '', email: '', password: '', role: 'pharmacist', branch_id: '', supplier_id: '' };

function scopeLabel(user) {
  if (user.role === 'admin') return 'All branches';
  if (user.role === 'pharmacist') return user.branch_name || 'No branch';
  if (user.supplier_name) return user.supplier_name;
  if (user.requested_supplier_name) return `Pending: ${user.requested_supplier_name}`;
  return 'Not linked';
}

export default function AdminSettingsPage() {
  const [tab, setTab] = useState('thresholds');
  const [settings, setSettings] = useState(null);
  const [users, setUsers] = useState(null);
  const [usersError, setUsersError] = useState('');
  const [branches, setBranches] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState(BLANK_USER);
  const [createErrors, setCreateErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [linkUser, setLinkUser] = useState(null);
  const [linkSupplierId, setLinkSupplierId] = useState('');
  const [linkError, setLinkError] = useState('');

  const loadUsers = useCallback(async () => {
    setUsersError('');
    try {
      const { data } = await api.get('/users');
      setUsers(data.items);
    } catch (e) {
      setUsers([]);
      setUsersError(getErrorMessage(e, 'Could not load users'));
    }
  }, []);

  useEffect(() => { getSettings().then(setSettings); }, []);
  useEffect(() => {
    if (tab !== 'users') return undefined;
    loadUsers();
    api.get('/branches', { params: { limit: 100 } }).then((r) => setBranches(r.data.items)).catch(() => {});
    api.get('/suppliers', { params: { limit: 100 } }).then((r) => setSuppliers(r.data.items)).catch(() => {});
    return undefined;
  }, [tab, loadUsers]);

  const setCreate = (k) => (e) => {
    setCreateForm((f) => ({ ...f, [k]: e.target.value }));
    setCreateErrors((x) => ({ ...x, [k]: undefined }));
  };

  const openCreate = () => {
    setCreateForm(BLANK_USER);
    setCreateErrors({});
    setCreateOpen(true);
  };

  const saveUser = async () => {
    const fe = {};
    if (createForm.name.trim().length < 2) fe.name = 'Name must be at least 2 characters';
    if (!createForm.email.trim()) fe.email = 'Email is required';
    if (createForm.password.length < 8) fe.password = 'Password must be at least 8 characters';
    if (createForm.role === 'pharmacist' && !createForm.branch_id) fe.branch_id = 'Select a branch';
    if (createForm.role === 'supplier' && !createForm.supplier_id) fe.supplier_id = 'Select a supplier company';
    setCreateErrors(fe);
    if (Object.keys(fe).length) return;
    setSaving(true);
    const body = {
      name: createForm.name.trim(),
      email: createForm.email.trim(),
      password: createForm.password,
      role: createForm.role,
    };
    if (createForm.role === 'pharmacist') body.branch_id = createForm.branch_id;
    if (createForm.role === 'supplier') body.supplier_id = createForm.supplier_id;
    try {
      await api.post('/users', body);
      toast.success('Account created');
      setCreateOpen(false);
      loadUsers();
    } catch (e) {
      setCreateErrors(getFieldErrors(e));
      toast.error(getErrorMessage(e, 'Could not create the account'));
    } finally {
      setSaving(false);
    }
  };

  const openLink = (user) => {
    setLinkUser(user);
    setLinkSupplierId(user.requested_supplier_id || '');
    setLinkError('');
  };

  const saveLink = async () => {
    if (!linkSupplierId) {
      setLinkError('Select a supplier company');
      return;
    }
    setSaving(true);
    try {
      await api.put(`/users/${linkUser.id}/link-supplier`, { supplier_id: linkSupplierId });
      toast.success('Supplier account linked');
      setLinkUser(null);
      loadUsers();
    } catch (e) {
      setLinkError(getFieldErrors(e).supplier_id || getErrorMessage(e, 'Could not link the account'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader title="Admin settings" description="Thresholds used by the forecasting and alert rules, and user management." />
      <div className="mb-5 inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-sm" role="tablist">
        {TABS.map(({ v, l, i: I }) => (
          <button
            key={v}
            role="tab"
            aria-selected={tab === v}
            onClick={() => setTab(v)}
            className={`inline-flex items-center gap-1.5 rounded-md px-4 py-1.5 font-medium ${tab === v ? 'bg-brand-50 text-brand-700' : 'text-slate-500 hover:text-slate-700'}`}
          >
            <I className="h-4 w-4" />{l}
          </button>
        ))}
      </div>

      {tab === 'thresholds' && (
        <div className="card max-w-3xl">
          <div className="card-header"><h2 className="card-title">Alert & reorder thresholds</h2><DataSourceBadge sprint={SPRINT.settings} /></div>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            {!settings
              ? [1, 2, 3, 4].map((i) => <div key={i} className="skeleton h-14" />)
              : FIELDS.map((f) => (
                <FormField key={f.key} label={f.label} hint={f.hint}>
                  <Input type="number" step={f.step} value={settings[f.key]} onChange={(e) => setSettings({ ...settings, [f.key]: e.target.value })} />
                </FormField>
              ))}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 px-5 py-3">
            <span className="text-xs text-slate-400">Saving to the settings collection is planned for Sprint 7</span>
            <Tooltip text="PUT /settings planned Sprint 7 (FR-4.7)"><Button icon={Save} disabled>Save</Button></Tooltip>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="card">
          <div className="card-header">
            <div className="flex items-center gap-2"><h2 className="card-title">Users</h2><DataSourceBadge live /></div>
            <Button size="sm" icon={Plus} onClick={openCreate}>Add account</Button>
          </div>
          {usersError && <div className="border-b border-red-100 bg-red-50 px-5 py-3 text-sm text-red-700" role="alert">{usersError}</div>}
          <DataTable
            loading={users === null}
            rows={users || []}
            rowKey="id"
            empty={<EmptyState icon={Users} title="No users yet" description="Create the first account from Add account." />}
            columns={[
              { key: 'name', header: 'Name', render: (r) => <div><p className="font-medium text-slate-800">{r.name}</p><p className="text-xs text-slate-400">{r.email}</p></div> },
              { key: 'role', header: 'Role', render: (r) => <Badge tone={ROLE_TONE[r.role]} className="capitalize">{r.role}</Badge> },
              { key: 'scope', header: 'Branch / supplier', render: (r) => scopeLabel(r) },
              { key: 'status', header: 'Status', render: (r) => (
                r.role === 'supplier' && !r.supplier_id
                  ? <Badge tone="amber" dot>Waiting for link</Badge>
                  : <Badge tone="green" dot>Active</Badge>
              ) },
              { key: 'a', header: '', align: 'right', render: (r) => (
                r.role === 'supplier' && !r.supplier_id
                  ? <Button size="sm" variant="secondary" onClick={() => openLink(r)}>Link company</Button>
                  : null
              ) },
            ]}
          />
        </div>
      )}

      <Modal open={createOpen} title="Add account" onClose={() => setCreateOpen(false)}
        footer={<><Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button><Button loading={saving} onClick={saveUser}>Create</Button></>}>
        <div className="space-y-4">
          <FormField label="Full name" required error={createErrors.name}><Input value={createForm.name} onChange={setCreate('name')} error={createErrors.name} /></FormField>
          <FormField label="Email" required error={createErrors.email}><Input type="email" value={createForm.email} onChange={setCreate('email')} error={createErrors.email} /></FormField>
          <FormField label="Password" required error={createErrors.password} hint="At least 8 characters"><Input type="password" value={createForm.password} onChange={setCreate('password')} error={createErrors.password} /></FormField>
          <FormField label="Role" required error={createErrors.role}><Select value={createForm.role} onChange={setCreate('role')} options={CREATE_ROLES} error={createErrors.role} /></FormField>
          {createForm.role === 'pharmacist' && (
            <FormField label="Branch" required error={createErrors.branch_id}>
              <Select value={createForm.branch_id} onChange={setCreate('branch_id')} placeholder="Select a pharmacy branch" options={branches.filter((b) => b.type === 'pharmacy').map((b) => ({ value: b.id, label: b.name }))} error={createErrors.branch_id} />
            </FormField>
          )}
          {createForm.role === 'supplier' && (
            <FormField label="Supplier company" required error={createErrors.supplier_id}>
              <Select value={createForm.supplier_id} onChange={setCreate('supplier_id')} placeholder="Select a supplier" options={suppliers.map((s) => ({ value: s.id, label: s.name }))} error={createErrors.supplier_id} />
            </FormField>
          )}
        </div>
      </Modal>

      <Modal open={!!linkUser} title="Link supplier company" onClose={() => setLinkUser(null)}
        footer={<><Button variant="secondary" onClick={() => setLinkUser(null)}>Cancel</Button><Button loading={saving} onClick={saveLink}>Link</Button></>}>
        {linkUser && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">{linkUser.name} ({linkUser.email}) asked to join {linkUser.requested_supplier_name || 'a company'}. Linking lets this account see that company&apos;s purchase orders.</p>
            <FormField label="Supplier company" required error={linkError}>
              <Select value={linkSupplierId} onChange={(e) => { setLinkSupplierId(e.target.value); setLinkError(''); }} placeholder="Select a supplier" options={suppliers.map((s) => ({ value: s.id, label: s.name }))} error={linkError} />
            </FormField>
          </div>
        )}
      </Modal>
    </div>
  );
}
