import { useLocation } from 'react-router-dom';
import { NAV_ITEMS } from '@/lib/nav';

function currentLabel(pathname: string) {
  const hit = NAV_ITEMS.find((item) =>
    item.path === '/' ? pathname === '/' : pathname === item.path || pathname.startsWith(`${item.path}/`),
  );
  return hit?.label ?? '';
}

export default function FeaturePageShell({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const label = currentLabel(pathname);

  return (
    <main className="px-6 py-8 md:px-10 md:py-10">
      <div className="mx-auto max-w-[980px]">
        {label && (
          <div className="mb-4 hidden items-center gap-2 lg:flex">
            <span className="text-sm text-wandor-muted">当前位置</span>
            <span className="rounded-full bg-wandor-dark px-3 py-1 text-sm font-semibold text-[#fafafa]">
              {label}
            </span>
          </div>
        )}
        <div className="rounded-3xl border border-[#e8e8e8] bg-white/90 p-6 shadow-[0_18px_40px_rgba(0,0,0,0.06)]">
          {children}
        </div>
      </div>
    </main>
  );
}
