import { Outlet, useLocation } from 'react-router-dom';
import TopNav from '@/components/layout/TopNav';

export default function AppShell() {
  const { pathname } = useLocation();
  const isHome = pathname === '/';

  return (
    <div className={`min-h-svh ${isHome ? 'bg-white' : 'bg-[#fafafa]'}`}>
      {!isHome && <TopNav variant="solid" />}
      <Outlet />
    </div>
  );
}
