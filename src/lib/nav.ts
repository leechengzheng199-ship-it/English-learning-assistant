export type NavItem = {
  path: string;
  label: string;
  requireAuth: boolean;
};

/** 主导航：从左到右，首页起 */
export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: '首页', requireAuth: false },
  { path: '/banks', label: '题库', requireAuth: true },
  { path: '/today', label: '今日', requireAuth: true },
  { path: '/words', label: '词库', requireAuth: true },
  { path: '/wrong', label: '错词', requireAuth: true },
  { path: '/progress', label: '进度', requireAuth: true },
  { path: '/study', label: '练习', requireAuth: true },
  { path: '/coach', label: '学习教练', requireAuth: true },
];

export function loginPath(redirect?: string) {
  if (!redirect || redirect === '/' || redirect === '/login') return '/login';
  return `/login?redirect=${encodeURIComponent(redirect)}`;
}
