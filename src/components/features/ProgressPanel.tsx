import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

type ProgressData = {
  recordUpdatedAt?: string;
  agentError?: { message: string };
  stats?: {
    covered?: number;
    graduatedCount?: number;
    accuracy?: number;
    stageDistribution?: Record<string, number>;
  };
};

export default function ProgressPanel() {
  const [status, setStatus] = useState('加载中…');
  const [body, setBody] = useState<React.ReactNode>(null);

  useEffect(() => {
    api<ProgressData>('/api/progress')
      .then((data) => {
        if (data.agentError) {
          setStatus(`Agent 离线：${data.agentError.message}`);
          setBody(null);
          return;
        }
        const s = data.stats || {};
        setStatus(`更新于 ${data.recordUpdatedAt || '—'}`);
        const dist = s.stageDistribution || {};
        setBody(
          <>
            <div className="mb-6 grid gap-3 sm:grid-cols-3">
              {[
                ['覆盖', s.covered ?? 0],
                ['毕业', s.graduatedCount ?? 0],
                ['正确率', s.accuracy == null ? '—' : `${Math.round(s.accuracy * 100)}%`],
              ].map(([k, v]) => (
                <div key={String(k)} className="rounded-2xl border border-[#e8e8e8] bg-white p-4">
                  <span className="text-sm text-wandor-muted">{k}</span>
                  <strong className="mt-1 block text-2xl">{v}</strong>
                </div>
              ))}
            </div>
            <h3 className="mb-3 text-lg font-medium">阶段分布</h3>
            <div className="grid gap-2">
              {Object.keys(dist).map((k) => (
                <div key={k} className="flex items-center justify-between rounded-xl border border-[#e8e8e8] bg-white p-3">
                  <div>Stage {k}</div>
                  <strong>{dist[k]}</strong>
                </div>
              ))}
            </div>
          </>,
        );
      })
      .catch((err) => setStatus(err.message));
  }, []);

  return (
    <div>
      <h2 className="mb-4 text-2xl font-medium text-wandor-text">学习进度</h2>
      <p className="mb-4 text-wandor-muted">{status}</p>
      {body}
    </div>
  );
}
