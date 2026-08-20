import { useNavigate } from 'react-router-dom';
import { useApp } from '@/context/AppContext';
import { loginPath } from '@/lib/nav';
import TopNav from '@/components/layout/TopNav';

type HeroProps = {
  onExplore?: () => void;
};

export default function Hero({ onExplore }: HeroProps) {
  const navigate = useNavigate();
  const { user } = useApp();

  const startLearning = () => {
    if (user) navigate('/today');
    else navigate(loginPath('/today'));
  };

  return (
    <section className="relative min-h-svh w-full overflow-hidden">
      <video
        className="absolute inset-0 z-0 h-full w-full object-cover"
        src="https://pollen-batch-41236914.figma.site/_components/v2/f0ee2dae7671c170c34f12e31c4cb41418976c98/769c564298c132f7919405cd9f17c1b1231f341d.769c5642.mp4"
        autoPlay
        muted
        loop
        playsInline
      />

      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-[687px]"
        style={{
          background: 'linear-gradient(180deg, rgba(255,255,255,1) 0%, rgba(255,255,255,0) 100%)',
        }}
      />

      <div className="relative z-[2]">
        <TopNav variant="overlay" />

        <div className="mx-auto flex max-w-[1360px] flex-col items-center px-6 pt-10 pb-24 text-center md:pt-16">
          <h1 className="mb-5 max-w-[820px] font-sans text-[clamp(40px,6vw,68px)] font-medium leading-[1.05] tracking-[-0.04em] text-wandor-text">
            今天，学哪一个词？
          </h1>
          <p className="mb-10 max-w-[520px] font-sans text-xl font-medium leading-relaxed text-wandor-muted">
            告诉词启你的目标与习惯：每天几分钟、想攻克哪类词汇。我们会为你规划专属英语学习路径。
          </p>

          <div className="relative min-h-[180px] w-[calc(100vw-48px)] overflow-hidden rounded-[44px] border-[3px] border-white bg-white/[0.06] shadow-[0_0_4px_0_rgba(0,0,0,0.15)] backdrop-blur-[20px] md:w-[701px]">
            <p className="px-7 pt-8 pb-20 text-left font-sans text-[17px] leading-relaxed font-medium break-words text-wandor-prompt md:px-8 md:pt-10 md:text-xl">
              我想提升会议场景的商务英语。每天大约 20 分钟，希望在语境中记单词，并重点攻克短语动词……
            </p>

            <button
              type="button"
              onClick={startLearning}
              className="absolute right-[21px] bottom-[21px] flex h-14 w-[156px] cursor-pointer items-center justify-center rounded-[44px] border-none bg-black font-sans text-base font-medium tracking-[0.02em] text-[#fafafa] shadow-[0_0_2px_0_rgba(0,0,0,0.05)] transition-all hover:bg-[#333] active:scale-95"
            >
              开始学习
            </button>
          </div>

          <button
            type="button"
            onClick={onExplore}
            className="mt-10 cursor-pointer border-none bg-transparent font-sans text-sm font-medium tracking-[0.04em] text-wandor-text transition-opacity hover:opacity-55"
          >
            向下了解功能 ↓
          </button>
        </div>
      </div>
    </section>
  );
}
