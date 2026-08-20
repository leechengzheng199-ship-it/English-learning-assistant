import { type FormEvent, useEffect, useState } from 'react';
import { api } from '@/lib/api';

type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
  meta?: string;
};

export default function CoachPanel() {
  const [agentStatus, setAgentStatus] = useState('检查 Agent 状态…');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [history, setHistory] = useState<{ role: string; content: string }[]>([]);

  useEffect(() => {
    api<{ online: boolean }>('/api/agent/status')
      .then((data) =>
        setAgentStatus(
          data.online ? 'Agent 在线' : 'Agent 离线（问答不可用，本地学习数据仍保留）',
        ),
      )
      .catch((err) => setAgentStatus(err.message));
  }, []);

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const question = String(fd.get('question') || '').trim();
    if (!question) return;

    setMessages((prev) => [...prev, { role: 'user', content: question }]);
    const priorHistory = history;
    setHistory((prev) => [...prev, { role: 'user', content: question }]);
    e.currentTarget.reset();

    try {
      const data = await api<{
        answer?: string;
        mode?: string;
        warning?: { code: string };
        citations?: { title: string; source: string }[];
      }>('/api/agent/ask', {
        method: 'POST',
        body: JSON.stringify({ question, history: priorHistory }),
      });
      const modeLabel =
        data.mode === 'model'
          ? '模型回答'
          : data.warning?.code === 'local_word_bank'
            ? '词库答疑'
            : data.warning?.code === 'local_citations'
              ? '知识预览'
              : '本地预览';
      const cites = (data.citations || []).map((c) => `${c.title} (${c.source})`).join('；');
      const warn =
        data.warning?.code &&
        !['local_word_bank', 'local_citations'].includes(data.warning.code)
          ? ` · ${data.warning.code}`
          : '';
      const meta = `${modeLabel}${warn}${cites ? ` · 引用：${cites}` : ''}`;
      const answer = String(data.answer || '');
      setMessages((prev) => [...prev, { role: 'assistant', content: answer, meta }]);
      setHistory((prev) => [...prev, { role: 'assistant', content: answer }]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: err instanceof Error ? err.message : '请求失败', meta: '请求失败' },
      ]);
    }
  };

  return (
    <div>
      <h2 className="mb-2 text-2xl font-medium text-wandor-text">Agent 学习教练</h2>
      <p className="mb-4 text-wandor-muted">{agentStatus}</p>
      <div className="mb-4 max-h-[420px] min-h-[220px] overflow-auto rounded-2xl border border-[#e8e8e8] bg-white p-3">
        {messages.map((m, i) => (
          <div
            key={i}
            className={`mb-2 max-w-[90%] rounded-xl px-3 py-2.5 ${
              m.role === 'user' ? 'ml-auto bg-[#e8f4ef]' : 'bg-[#f7f1e8]'
            }`}
          >
            <div className="whitespace-pre-wrap">{m.content}</div>
            {m.meta && <div className="mt-1 text-xs text-wandor-muted">{m.meta}</div>}
          </div>
        ))}
      </div>
      <form onSubmit={onSubmit} className="grid gap-3">
        <textarea
          name="question"
          rows={3}
          maxLength={6000}
          placeholder="例如：解释 apple 的用法"
          required
          className="rounded-xl border border-[#e0e0e0] px-3 py-2"
        />
        <button
          type="submit"
          className="w-fit cursor-pointer rounded-full border-none bg-wandor-dark px-5 py-2.5 font-medium text-[#fafafa] transition-all hover:bg-[#333] active:scale-95"
        >
          提问
        </button>
      </form>
      <p className="mt-3 text-sm text-wandor-muted">
        对话保存在本页内存；刷新后会清空。回答不会自动写入学习记录。
      </p>
    </div>
  );
}
