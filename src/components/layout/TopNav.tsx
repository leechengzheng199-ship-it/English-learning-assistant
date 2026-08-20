import { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { NAV_ITEMS, loginPath } from '@/lib/nav';

type TopNavProps = {
  variant?: 'overlay' | 'solid';
};

function isActivePath(pathname: string, path: string) {
  if (path === '/') return pathname === '/';
  return pathname === path || pathname.startsWith(`${path}/`);
}

export default function TopNav({ variant = 'solid' }: TopNavProps) {
  const { user, logout } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const isOverlay = variant === 'overlay';
  const current = NAV_ITEMS.find((item) => isActivePath(location.pathname, item.path));

  const goNav = (path: string, requireAuth: boolean) => {
    setOpen(false);
    if (requireAuth && !user) {
      navigate(loginPath(path));
      return;
    }
    navigate(path);
  };

  return (
    <header
      className={`relative z-30 w-full ${
        isOverlay
          ? 'bg-transparent'
          : 'border-b border-[#e8e8e8] bg-white/90 backdrop-blur-md'
      }`}
    >
      <nav className="relative mx-auto flex max-w-[1360px] items-center justify-between px-6 py-4 md:px-10">
        <Link
          to="/"
          className="select-none font-display text-[28px] leading-none text-black no-underline md:text-[32px]"
          onClick={() => setOpen(false)}
        >
          词启
        </Link>

        <div className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1.5 lg:flex">
          {NAV_ITEMS.map((item) => {
            const active = isActivePath(location.pathname, item.path);
            return (
              <button
                key={item.path}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => goNav(item.path, item.requireAuth)}
                className={`relative cursor-pointer rounded-full border-none px-3.5 py-2 font-sans text-[14px] transition-all ${
                  active
                    ? 'bg-wandor-dark font-semibold text-[#fafafa] shadow-[0_1px_0_rgba(0,0,0,0.08)]'
                    : 'bg-transparent font-medium text-wandor-muted hover:bg-[#f3f3f3] hover:text-wandor-text'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-4">
          {user ? (
            <div className="hidden items-center gap-3 sm:flex">
              <span className="max-w-[160px] truncate text-sm text-wandor-muted">{user.email}</span>
              <button
                type="button"
                onClick={() => {
                  void logout().then(() => navigate('/'));
                }}
                className="cursor-pointer rounded-full border border-[#e0e0e0] bg-transparent px-3 py-1.5 text-sm transition-opacity hover:opacity-70"
              >
                退出
              </button>
            </div>
          ) : (
            <Link
              to={loginPath(location.pathname === '/' ? '/today' : location.pathname)}
              className="hidden cursor-pointer border-none bg-transparent font-sans text-[14px] font-semibold text-[#292929] no-underline transition-opacity hover:opacity-55 sm:inline"
            >
              登录
            </Link>
          )}

          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e0e0e0] bg-white/80 lg:hidden"
            aria-label={open ? '关闭菜单' : '打开菜单'}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </nav>

      {/* 移动端：顶栏下显示当前位置，避免汉堡菜单收起后丢失方位 */}
      {!isOverlay && current && (
        <div className="border-t border-[#f0f0f0] px-6 py-2 lg:hidden">
          <p className="mx-auto max-w-[1360px] text-sm text-wandor-muted">
            当前位置：
            <span className="ml-1 font-semibold text-wandor-text">{current.label}</span>
          </p>
        </div>
      )}

      {open && (
        <div className="border-t border-[#e8e8e8] bg-white px-6 py-4 lg:hidden">
          <div className="mx-auto flex max-w-[1360px] flex-col gap-2">
            {NAV_ITEMS.map((item) => {
              const active = isActivePath(location.pathname, item.path);
              return (
                <button
                  key={item.path}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => goNav(item.path, item.requireAuth)}
                  className={`rounded-xl px-3 py-2.5 text-left text-[15px] font-medium ${
                    active
                      ? 'bg-wandor-dark text-[#fafafa]'
                      : 'text-wandor-text hover:bg-[#f5f5f5]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  void logout().then(() => navigate('/'));
                }}
                className="rounded-xl px-3 py-2.5 text-left text-[15px] text-wandor-muted"
              >
                退出（{user.email}）
              </button>
            ) : (
              <NavLink
                to={loginPath('/today')}
                onClick={() => setOpen(false)}
                className="rounded-xl px-3 py-2.5 text-[15px] font-medium text-wandor-text no-underline"
              >
                登录
              </NavLink>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
