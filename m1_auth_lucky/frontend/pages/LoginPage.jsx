import { Eye, EyeOff, LogIn } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Button, DataSourceBadge, FormField, Input } from '@m2/components/ui';
import { getErrorMessage, getFieldErrors } from '../api/client';
import { homePathFor, useAuth } from '../context/AuthContext';
import AuthShell from './AuthShell';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function LoginPage() {
  const { login, isAuthenticated, role } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  if (isAuthenticated) return <Navigate to={homePathFor(role)} replace />;

  const validate = () => {
    const e = {};
    if (!EMAIL_RE.test(form.email.trim())) e.email = 'Enter a valid email address';
    if (!form.password) e.password = 'Password is required';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev) => {
    ev.preventDefault();
    setFormError('');
    if (!validate()) return;
    setBusy(true);
    try {
      const user = await login(form.email.trim(), form.password);
      toast.success(`Welcome, ${user.name}`);
      const from = location.state?.from;
      navigate(from && from !== '/login' ? from : homePathFor(user.role), { replace: true });
    } catch (err) {
      setFormError(getErrorMessage(err, 'Login failed'));
      setErrors(getFieldErrors(err));
    } finally {
      setBusy(false);
    }
  };

  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); };

  return (
    <AuthShell>
      <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold tracking-tight text-slate-900">Sign in</h1><DataSourceBadge live /></div>
      <p className="mt-1 text-sm text-slate-500">Use your work account to continue.</p>

      <form onSubmit={submit} noValidate className="mt-6 space-y-4">
        {formError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{formError}</div>}
        <FormField label="Email" htmlFor="email" error={errors.email}>
          <Input id="email" type="email" autoComplete="username" value={form.email} onChange={set('email')} error={errors.email} placeholder="you@example.com" />
        </FormField>
        <FormField label="Password" htmlFor="password" error={errors.password}>
          <div className="relative">
            <Input id="password" type={show ? 'text' : 'password'} autoComplete="current-password" value={form.password} onChange={set('password')} error={errors.password} className="pr-10" />
            <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 hover:text-slate-600" aria-label={show ? 'Hide password' : 'Show password'}>
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </FormField>
        <Button type="submit" className="w-full" size="lg" loading={busy} icon={LogIn}>Sign in</Button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-500">
        New here? <Link to="/register" className="font-medium text-brand-600 hover:text-brand-700">Create an account</Link>
      </p>
    </AuthShell>
  );
}
