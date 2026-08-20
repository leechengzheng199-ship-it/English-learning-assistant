import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { useApp } from '@/context/AppContext';

type Word = {
  word: string;
  phonetic: string;
  pos: string;
  meaning: string;
  example_en: string;
  level: string;
};

export default function WordsPanel() {
  const { setUser } = useApp();
  const [q, setQ] = useState('');
  const [level, setLevel] = useState('');
  const [status, setStatus] = useState('');
  const [words, setWords] = useState<Word[]>([]);

  const refresh = useCallback(() => {
    setStatus('加载中…');
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (level) params.set('level', level);
    api<{ words: Word[]; bankId?: string }>(`/api/words?${params}`)
      .then((data) => {
        const bankHint = data.bankId ? ` · 题库 ${data.bankId}` : '';
        setStatus(`共 ${data.words.length} 个词${bankHint}`);
        setWords(data.words);
      })
      .catch((err: ApiError) => {
        setStatus(err.message);
        if (err.status === 401) setUser(null);
      });
  }, [q, level, setUser]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <div>
      <h2 className="mb-4 text-2xl font-medium text-wandor-text">单词题库</h2>
      <div className="mb-4 flex flex-wrap gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜索单词 / 释义"
          className="min-w-[180px] flex-1 rounded-xl border border-[#e0e0e0] px-3 py-2"
        />
        <select value={level} onChange={(e) => setLevel(e.target.value)} className="rounded-xl border border-[#e0e0e0] px-3 py-2">
          <option value="">全部等级</option>
          <option value="CET4">CET4</option>
          <option value="CET6">CET6</option>
          <option value="IELTS">IELTS</option>
          <option value="A1">A1</option>
          <option value="A2">A2</option>
          <option value="B1">B1</option>
        </select>
        <button
          type="button"
          onClick={refresh}
          className="cursor-pointer rounded-full border border-[#e0e0e0] bg-white px-4 py-2 font-medium transition-opacity hover:opacity-70"
        >
          搜索
        </button>
      </div>
      <p className="mb-3 text-wandor-muted">{status}</p>
      <div className="grid gap-2">
        {words.length === 0 && status && !status.startsWith('加载') && (
          <p className="text-wandor-muted">暂无数据</p>
        )}
        {words.map((w) => (
          <div key={w.word} className="grid grid-cols-[1fr_auto] gap-2 rounded-xl border border-[#e8e8e8] bg-white p-3">
            <div>
              <strong>{w.word}</strong>{' '}
              <small className="text-wandor-muted">
                {w.phonetic} · {w.pos}
              </small>
              <div>{w.meaning}</div>
              <small className="text-wandor-muted">{w.example_en}</small>
            </div>
            <small className="text-wandor-muted">{w.level}</small>
          </div>
        ))}
      </div>
    </div>
  );
}
