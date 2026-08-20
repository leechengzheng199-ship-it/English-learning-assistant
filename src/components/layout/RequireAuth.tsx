import { Navigate, useLocation } from 'react-router-dom';
import { useApp } from '@/context/AppContext';
import { loginPath } from '@/lib/nav';

export default function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useApp();
  const location = useLocation();

  if (!authReady) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-wandor-muted">
        加载中…
      </div>
    );
  }

  if (!user) {
    return <Navigate to={loginPath(location.pathname + location.search)} replace />;
  }

  return children;
}
