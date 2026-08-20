import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, api } from '@/lib/api';
import { useApp } from '@/context/AppContext';

type DashboardData = {
  today: string;
  stats?: {
    covered?: number;
    accuracy?: number;
    dueCount?: number;
  };
  planPreview?: { count?: number };
  agentError?: { message: string };
};

export default function DashboardPanel() {
  const { setUser, setStudyMode } = useApp();
  const navigate = useNavigate();
  const [status, setStatus] = useState('加载中…');
  const [stats, setStats] = useState<[string, string | number][]>([]);

  useEffect(() => {
    api<DashboardData>('/api/dashboard')
      .then((data) => {
        if (data.agentError) {
          setStatus(`Agent 暂不可用：${data.agentError.message}（本地词库仍可浏览）`);
        } else {
          setStatus(`日期 ${data.today}`);
        }
        const s = data.stats || {};
        setStats([
          ['覆盖词数', s.covered ?? '—'],
          ['正确率', s.accuracy == null ? '—' : `${Math.round(s.accuracy * 100)}%`],
          ['到期词', s.dueCount ?? '—'],
          ['今日计划', data.planPreview?.count ?? '—'],
        ]);
      })
      .catch((err: ApiError) => {
        setStatus(err.status === 401 ? '登录已过期，请重新登录' : err.message);
        if (err.status === 401) setUser(null);
      });
  }, [setUser]);

  const startStudy = (mode: string) => {
    setStudyMode(mode);
    navigate('/study');
  };

  return (
    <div>
      <h2 className="mb-2 text-2xl font-medium text-wandor-text">今日学习</h2>
      <p className="mb-4 text-wandor-muted">{status}</p>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map(([k, v]) => (
          <div key={k} className="rounded-2xl border border-[#e8e8e8] bg-white p-4">
            <span className="text-sm text-wandor-muted">{k}</span>
            <strong className="mt-1 block text-2xl text-wandor-text">{v}</strong>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => startStudy('daily')}
          className="cursor-pointer rounded-full border-none bg-wandor-dark px-5 py-2.5 font-medium text-[#fafafa] transition-all hover:bg-[#333] active:scale-95"
        >
          开始每日学习
        </button>
        <button
          type="button"
          onClick={() => startStudy('wrong')}
          className="cursor-pointer rounded-full border border-[#e0e0e0] bg-white px-5 py-2.5 font-medium text-wandor-text transition-opacity hover:opacity-70"
        >
          复习错词
        </button>
      </div>
    </div>
  );
}
