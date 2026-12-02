import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Building2 } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Button, ErrorBox, Field } from '../components/ui';
import { GUIDE_PATHS } from './public/paths';

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login(email, password);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] items-center justify-center py-10 bg-gradient-to-br from-brand-900 via-brand-800 to-brand-700 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-3 text-white">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/10">
            <Building2 className="h-6 w-6" />
          </div>
          <div>
            <div className="text-lg font-bold tracking-wide">EUROWINDOW</div>
            <div className="text-xs text-brand-100">QA/QC Document Management System</div>
          </div>
        </div>
        <form onSubmit={submit} className="card space-y-4 p-6">
          <h1 className="text-base font-semibold text-slate-900">Đăng nhập</h1>
          <Field label="Email" required>
            <input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          </Field>
          <Field label="Mật khẩu" required>
            <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          <ErrorBox error={error} />
          <Button type="submit" className="w-full" loading={loading}>
            Đăng nhập
          </Button>
        </form>
        <p className="mt-4 text-center text-xs text-brand-100">
          Lần đầu sử dụng? Xem{' '}
          <Link to={GUIDE_PATHS.user} className="font-semibold text-white underline-offset-2 hover:underline">hướng dẫn sử dụng</Link> hoặc{' '}
          <Link to={GUIDE_PATHS.trial} className="font-semibold text-white underline-offset-2 hover:underline">chạy thử một Block</Link>.
        </p>
      </div>
    </div>
  );
}
