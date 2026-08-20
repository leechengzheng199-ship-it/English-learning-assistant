import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

type WrongWord = {
  word: string;
  wrongCount: number;
  stage: number;
  nextReviewDate?: string;
};

export default function WrongPanel() {
  const [status, setStatus] = useState('加载中…');
  const [words, setWords] = useState<WrongWord[]>([]);

  useEffect(() => {
    api<{ words: WrongWord[] }>('/api/review/wrong')
      .then((data) => {
        const list = data.words || [];
        setStatus(list.length ? `共 ${list.length} 个错词` : '暂无错词');
        setWords(list);
      })
      .catch((err) => setStatus(err.message));
  }, []);

  return (
    <div>
      <h2 className="mb-4 text-2xl font-medium text-wandor-text">错词复习</h2>
      <p className="mb-3 text-wandor-muted">{status}</p>
      <div className="grid gap-2">
        {words.map((w) => (
          <div key={w.word} className="grid grid-cols-[1fr_auto] gap-2 rounded-xl border border-[#e8e8e8] bg-white p-3">
            <div>
              <strong>{w.word}</strong>
              <div className="text-sm text-wandor-muted">
                错误 {w.wrongCount} · 阶段 {w.stage}
              </div>
            </div>
            <small className="text-wandor-muted">{w.nextReviewDate || ''}</small>
          </div>
        ))}
      </div>
    </div>
  );
}
