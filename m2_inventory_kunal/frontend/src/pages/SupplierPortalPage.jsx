import { Check, ClipboardList, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api, { getErrorMessage } from '@m1/api/client';
import { useAuth } from '@m1/context/AuthContext';
import { Button, DataSourceBadge, DataTable, EmptyState, PageHeader, Tooltip } from '../components/ui';
import { fmtDateTime, num } from '../lib/format';
import { StatusPill } from './PurchaseOrdersPage';

const TIP = 'Confirm / reject planned Sprint 4 (FR-2.8)';

export default function SupplierPortalPage() {
  const { user, updateUser } = useAuth();
  const [profile, setProfile] = useState(user);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState('');
  const limit = 10;
  const linked = !!profile?.supplier_id;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setProfileError('');
    api.get('/users/me')
      .then(({ data }) => {
        if (cancelled) return null;
        setProfile(data.user);
        updateUser(data.user);
        if (!data.user.supplier_id) {
          setRows([]);
          setTotal(0);
          return null;
        }
        return api.get('/purchase-orders', { params: { page, limit } });
      })
      .then((res) => {
        if (cancelled || !res) return;
        setRows(res.data.items);
        setTotal(res.data.total);
      })
      .catch((e) => {
        if (cancelled) return;
        setProfileError(getErrorMessage(e));
        toast.error(getErrorMessage(e));
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [page, updateUser]);

  const pending = rows.filter((r) => r.status === 'Pending').length;
  const company = profile?.supplier_name || profile?.requested_supplier_name || 'your company';

  if (!loading && !linked) {
    return (
      <div>
        <PageHeader title="Supplier portal" description="Your account is waiting for an admin to link it to a company." badge={<DataSourceBadge live />} />
        <div className="card">
          <EmptyState
            icon={ClipboardList}
            title="Waiting for an admin to link your company"
            description={`You asked to join ${company}. Purchase orders stay hidden until an admin confirms the link.`}
          />
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Supplier portal" description={`Orders placed with ${company}. You only see your own orders.`} badge={<DataSourceBadge live />} />
      {profileError && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{profileError}</div>}
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <div className="card p-4"><p className="text-xs text-slate-500">Total orders</p><p className="mt-1 text-2xl font-semibold text-slate-800">{loading ? '…' : total}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">Awaiting your confirmation</p><p className="mt-1 text-2xl font-semibold text-amber-600">{loading ? '…' : pending}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">Company</p><p className="mt-1 truncate text-base font-semibold text-slate-800">{loading ? '…' : (profile?.supplier_name || '—')}</p></div>
      </div>
      <div className="card">
        <DataTable loading={loading} rows={rows} pagination={{ page, limit, total, onPage: setPage }}
          empty={<EmptyState icon={ClipboardList} title="No orders yet" description="Orders raised by pharmacies for your company will appear here." />}
          columns={[
            { key: 'created_at', header: 'Received', render: (r) => fmtDateTime(r.created_at) },
            { key: 'drug_name', header: 'Drug', render: (r) => <span className="font-medium text-slate-800">{r.drug_name}</span> },
            { key: 'branch_name', header: 'Deliver to' },
            { key: 'quantity', header: 'Qty', align: 'right', render: (r) => num(r.quantity) },
            { key: 'status', header: 'Status', render: (r) => <StatusPill status={r.status} /> },
            { key: 'a', header: 'Actions', render: () => (
              <div className="flex gap-1">
                <Tooltip text={TIP}><Button size="sm" variant="secondary" icon={Check} disabled>Confirm</Button></Tooltip>
                <Tooltip text={TIP}><Button size="sm" variant="ghost" icon={X} disabled>Reject</Button></Tooltip>
              </div>
            ) },
          ]} />
      </div>
    </div>
  );
}
