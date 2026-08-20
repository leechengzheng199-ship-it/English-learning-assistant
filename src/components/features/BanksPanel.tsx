import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '@/lib/api';

type Bank = {
  id: string;
  name: string;
  description: string;
  exam: string;
  selected: boolean;
  wordCount: number;
  seedCount: number;
  imported: boolean;
  importSource: string | null;
  importedAt: string | null;
};

export default function BanksPanel() {
  const navigate = useNavigate();
  const [banks, setBanks] = useState<Bank[]>([]);
  const [status, setStatus] = useState('加载题库…');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingBankId, setPendingBankId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(() => {
    setStatus('加载题库…');
    api<{ banks: Bank[]; selectedBankId: string }>('/api/banks')
      .then((data) => {
        setBanks(data.banks || []);
        const cur = data.banks?.find((b) => b.selected);
        setStatus(cur ? `当前题库：${cur.name}（${cur.wordCount} 词）` : '请选择题库开始学习');
      })
      .catch((err) => setStatus(err.message));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const select = async (bankId: string) => {
    setBusyId(bankId);
    try {
      await api('/api/banks/select', {
        method: 'POST',
        body: JSON.stringify({ bankId }),
      });
      refresh();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : '选择失败');
    } finally {
      setBusyId(null);
    }
  };

  const openFilePicker = (bankId: string) => {
    setPendingBankId(bankId);
    // reset so selecting the same file again still fires change
    if (fileInputRef.current) fileInputRef.current.value = '';
    fileInputRef.current?.click();
  };

  const onFileChosen = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const bankId = pendingBankId;
    setPendingBankId(null);
    if (!file || !bankId) return;

    setBusyId(bankId);
    setStatus(`正在导入 ${file.name}…`);
    try {
      const text = await file.text();
      let words: unknown = null;
      let content: string | undefined;

      const name = file.name.toLowerCase();
      if (name.endsWith('.json')) {
        try {
          const parsed = JSON.parse(text);
          words = Array.isArray(parsed) ? parsed : parsed?.words;
          if (!Array.isArray(words)) {
            throw new Error('JSON 需为词条数组，或包含 words 数组字段');
          }
        } catch (err) {
          throw new Error(err instanceof Error ? err.message : 'JSON 解析失败');
        }
      } else {
        content = text;
      }

      const result = await api<{
        importedCount: number;
        source: string;
        fileName?: string;
      }>(`/api/banks/${bankId}/import`, {
        method: 'POST',
        body: JSON.stringify({
          words,
          content,
          fileName: file.name,
        }),
      });
      setStatus(`已导入 ${result.importedCount} 词（${file.name}）`);
      refresh();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : '导入失败');
    } finally {
      setBusyId(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div>
      <h2 className="mb-2 text-2xl font-medium text-wandor-text">选择题库</h2>
      <p className="mb-2 text-wandor-muted">
        目前提供四六级与雅思两套题库。点击「从本地导入」可上传你的词表文件。
      </p>
      <p className="mb-2 text-sm text-wandor-muted">
        支持格式：JSON 词表（数组），或文本/CSV（每行 <code className="rounded bg-[#f3f3f3] px-1">单词,释义</code>）。
      </p>
      <p className="mb-6 text-sm text-wandor-muted">{status}</p>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.txt,.csv,application/json,text/plain,text/csv"
        className="hidden"
        onChange={onFileChosen}
      />

      <div className="grid gap-4 md:grid-cols-2">
        {banks.map((b) => (
          <article
            key={b.id}
            className={`rounded-3xl border p-5 ${
              b.selected ? 'border-wandor-dark bg-[#f7f7f7]' : 'border-[#e8e8e8] bg-white'
            }`}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-xl font-semibold text-wandor-text">{b.name}</h3>
              {b.selected && (
                <span className="rounded-full bg-wandor-dark px-2.5 py-1 text-xs font-medium text-[#fafafa]">
                  学习中
                </span>
              )}
            </div>
            <p className="mb-1 text-sm text-wandor-muted">{b.exam}</p>
            <p className="mb-4 text-sm leading-relaxed text-wandor-text">{b.description}</p>
            <div className="mb-4 space-y-1 text-sm text-wandor-muted">
              <div>可用词数：{b.wordCount}</div>
              <div>内置资料：{b.seedCount} 词</div>
              <div>
                导入状态：
                {b.imported
                  ? `${b.importSource === 'upload' ? '已上传文件' : '已导入'}${
                      b.importedAt ? ` · ${b.importedAt.slice(0, 10)}` : ''
                    }`
                  : '尚未上传（将使用内置资料）'}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyId === b.id || b.selected}
                onClick={() => select(b.id)}
                className="cursor-pointer rounded-full border-none bg-wandor-dark px-4 py-2 text-sm font-medium text-[#fafafa] transition-all hover:bg-[#333] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {b.selected ? '已选择' : '选择此题库'}
              </button>
              <button
                type="button"
                disabled={busyId === b.id}
                onClick={() => openFilePicker(b.id)}
                className="cursor-pointer rounded-full border border-[#e0e0e0] bg-white px-4 py-2 text-sm font-medium transition-opacity hover:opacity-70 disabled:opacity-50"
              >
                {busyId === b.id ? '导入中…' : '从本地导入'}
              </button>
            </div>
          </article>
        ))}
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => navigate('/today')}
          className="cursor-pointer rounded-full border-none bg-wandor-dark px-5 py-2.5 font-medium text-[#fafafa] transition-all hover:bg-[#333]"
        >
          进入今日学习
        </button>
        <button
          type="button"
          onClick={() => navigate('/words')}
          className="cursor-pointer rounded-full border border-[#e0e0e0] bg-white px-5 py-2.5 font-medium transition-opacity hover:opacity-70"
        >
          浏览当前词库
        </button>
      </div>
    </div>
  );
}
