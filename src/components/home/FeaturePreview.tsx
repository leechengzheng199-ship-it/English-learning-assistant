import { useNavigate } from 'react-router-dom';
import { BookOpen, CalendarDays, ChartColumn, MessageCircle, PenLine, RotateCcw } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { loginPath } from '@/lib/nav';

const FEATURES = [
  {
    path: '/today',
    title: '今日',
    desc: '查看覆盖词数、正确率与今日计划，一键开始每日学习。',
    preview: (
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          ['覆盖', '20'],
          ['正确率', '—'],
          ['计划', '5'],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-[#f7f7f7] px-2 py-3">
            <div className="text-xs text-wandor-muted">{k}</div>
            <div className="mt-1 text-lg font-semibold text-wandor-text">{v}</div>
          </div>
        ))}
      </div>
    ),
    cta: '进入今日',
    icon: CalendarDays,
  },
  {
    path: '/words',
    title: '词库',
    desc: '按等级浏览单词、释义与例句，快速检索你要学的词。',
    preview: (
      <div className="space-y-2 text-left">
        <div className="rounded-xl border border-[#ececec] px-3 py-2">
          <strong>apple</strong> <span className="text-xs text-wandor-muted">A1 · n.</span>
          <div className="text-sm text-wandor-muted">苹果</div>
        </div>
        <div className="rounded-xl border border-[#ececec] px-3 py-2">
          <strong>brief</strong> <span className="text-xs text-wandor-muted">B1 · adj.</span>
          <div className="text-sm text-wandor-muted">简短的</div>
        </div>
      </div>
    ),
    cta: '浏览词库',
    icon: BookOpen,
  },
  {
    path: '/wrong',
    title: '错词',
    desc: '集中复盘答错的词，按阶段安排下一次复习时间。',
    preview: (
      <div className="rounded-xl border border-[#ececec] px-3 py-3 text-left text-sm">
        <div className="font-medium">短语动词（look up）</div>
        <div className="mt-1 text-wandor-muted">错误 2 · 阶段 1 · 待复习</div>
      </div>
    ),
    cta: '查看错词',
    icon: RotateCcw,
  },
  {
    path: '/progress',
    title: '进度',
    desc: '追踪覆盖、毕业词与阶段分布，看见学习曲线。',
    preview: (
      <div className="space-y-2">
        {[70, 45, 25].map((w, i) => (
          <div key={i} className="h-2 overflow-hidden rounded-full bg-[#f0f0f0]">
            <div className="h-full rounded-full bg-wandor-dark" style={{ width: `${w}%` }} />
          </div>
        ))}
      </div>
    ),
    cta: '看进度',
    icon: ChartColumn,
  },
  {
    path: '/study',
    title: '练习',
    desc: '选择题即时反馈，支持每日学习与错词专项练习。',
    preview: (
      <div className="rounded-xl border border-[#ececec] px-3 py-3 text-left text-sm">
        <div className="mb-2 font-medium">「简短的」对应哪个英文词？</div>
        <div className="grid gap-1.5">
          <div className="rounded-lg bg-[#f7f7f7] px-2 py-1.5">brief</div>
          <div className="rounded-lg bg-[#f7f7f7] px-2 py-1.5">brave</div>
        </div>
      </div>
    ),
    cta: '开始练习',
    icon: PenLine,
  },
  {
    path: '/coach',
    title: '学习教练',
    desc: '向 Agent 提问用法、例句与学习建议，随时答疑。',
    preview: (
      <div className="space-y-2 text-left text-sm">
        <div className="ml-auto max-w-[80%] rounded-xl bg-[#e8f4ef] px-3 py-2">请解释 apple 的常见用法</div>
        <div className="max-w-[85%] rounded-xl bg-[#f7f1e8] px-3 py-2 text-wandor-muted">
          apple 作名词指「苹果」，也常出现在习语里，比如 the apple of one's eye…
        </div>
      </div>
    ),
    cta: '向教练提问',
    icon: MessageCircle,
  },
];

export default function FeaturePreview() {
  const navigate = useNavigate();
  const { user } = useApp();

  const go = (path: string) => {
    if (!user) navigate(loginPath(path));
    else navigate(path);
  };

  return (
    <section id="preview" className="bg-[#fafafa] px-6 py-16 md:px-10">
      <div className="mx-auto max-w-[1100px]">
        <div className="mb-10 text-center">
          <h2 className="mb-3 text-[clamp(28px,4vw,40px)] font-medium tracking-[-0.03em] text-wandor-text">
            一站式英语学习空间
          </h2>
          <p className="mx-auto max-w-[520px] text-lg text-wandor-muted">
            从今日计划到词库、错词、练习与教练，导航从左到右即可到达每一项能力。
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <article
                key={f.path}
                className="flex flex-col rounded-3xl border border-[#e8e8e8] bg-white p-5 shadow-[0_12px_30px_rgba(0,0,0,0.04)]"
              >
                <div className="mb-4 flex items-center gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f3f3f3]">
                    <Icon className="h-4 w-4 text-wandor-text" />
                  </span>
                  <h3 className="text-lg font-semibold text-wandor-text">{f.title}</h3>
                </div>
                <p className="mb-4 text-sm leading-relaxed text-wandor-muted">{f.desc}</p>
                <div className="mb-5 flex-1">{f.preview}</div>
                <button
                  type="button"
                  onClick={() => go(f.path)}
                  className="mt-auto cursor-pointer rounded-full border-none bg-wandor-dark px-4 py-2.5 text-sm font-medium text-[#fafafa] transition-all hover:bg-[#333] active:scale-95"
                >
                  {f.cta}
                </button>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
