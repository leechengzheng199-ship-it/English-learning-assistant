import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import AuthPanel from '@/components/features/AuthPanel';
import FeaturePageShell from '@/components/layout/FeaturePageShell';
import { useApp } from '@/context/AppContext';

export default function LoginPage() {
  const { user, authReady } = useApp();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const redirect = params.get('redirect') || '/today';

  if (!authReady) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-wandor-muted">加载中…</div>
    );
  }

  if (user) {
    return <Navigate to={redirect} replace />;
  }

  return (
    <FeaturePageShell>
      <AuthPanel
        onSuccess={() => {
          navigate(redirect, { replace: true });
        }}
      />
    </FeaturePageShell>
  );
}
