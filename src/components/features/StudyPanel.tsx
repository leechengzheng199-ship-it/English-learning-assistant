import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useApp } from '@/context/AppContext';

type Question = {
  type: string;
  prompt: string;
  options: { label: string }[];
};

type Session = {
  id: string;
  cursor: number;
  total: number;
  completed?: boolean;
  score?: { correct: number; total: number };
};

type QuizPayload = {
  session: Session;
  question?: Question;
};

export default function StudyPanel() {
  const { studyMode, setStudyMode } = useApp();
  const mode = studyMode || 'daily';
  const [status, setStatus] = useState('创建学习会话…');
  const [quiz, setQuiz] = useState<QuizPayload | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const renderQuiz = useCallback((payload: QuizPayload, flash?: string) => {
    setSessionId(payload.session.id);
    if (!payload.question) {
      setQuiz(null);
      setStatus(
        payload.session?.completed
          ? `本轮结束：正确 ${payload.session.score?.correct}/${payload.session.score?.total}`
          : '当前没有题目',
      );
      return;
    }
    setQuiz(payload);
    setStatus(
      `进度 ${payload.session.cursor}/${payload.session.total}${flash ? ` · ${flash}` : ''}`,
    );
  }, []);

  useEffect(() => {
    if (!studyMode) setStudyMode('daily');
  }, [studyMode, setStudyMode]);

  useEffect(() => {
    setStatus('创建学习会话…');
    setQuiz(null);
    api<QuizPayload>('/api/study/sessions', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    })
      .then(renderQuiz)
      .catch((err) => {
        setStatus(err.message);
        setQuiz(null);
      });
  }, [mode, renderQuiz]);

  const answer = async (optionIndex: number) => {
    if (!sessionId) return;
    try {
      const result = await api<QuizPayload & { correct?: boolean }>(
        `/api/study/sessions/${sessionId}/answer`,
        { method: 'POST', body: JSON.stringify({ optionIndex }) },
      );
      setTimeout(
        () => renderQuiz(result, result.correct ? '回答正确' : '回答错误'),
        350,
      );
    } catch (err) {
      setStatus(err instanceof Error ? err.message : '请求失败');
    }
  };

  return (
    <div>
      <h2 className="mb-4 text-2xl font-medium text-wandor-text">学习练习</h2>
      <p className="mb-4 text-wandor-muted">{status}</p>
      {quiz?.question && (
        <div className="rounded-2xl border border-[#e8e8e8] bg-white p-5">
          <div className="mb-2 font-semibold tracking-wide text-wandor-muted uppercase">
            {quiz.question.type === 'zh2en'
              ? '中译英'
              : quiz.question.type === 'en2zh'
                ? '英译中'
                : quiz.question.type === 'cloze'
                  ? '填空'
                  : quiz.question.type}
          </div>
          <p className="mb-4 text-lg leading-8 break-words text-wandor-text">
            {quiz.question.prompt}
          </p>
          <div className="grid gap-2">
            {quiz.question.options.map((o, i) => (
              <button
                key={`${o.label}-${i}`}
                type="button"
                onClick={() => answer(i)}
                className="cursor-pointer rounded-xl border border-[#e0e0e0] bg-[#fafafa] px-4 py-3 text-left leading-7 break-words transition-colors hover:bg-[#f0f0f0]"
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
