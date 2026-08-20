import { type FormEvent, useState } from 'react';
import { ApiError, api, type User } from '@/lib/api';
import { useApp } from '@/context/AppContext';

function AuthForm({
  title,
  onSubmit,
}: {
  title: string;
  onSubmit: (fd: FormData) => Promise<void>;
}) {
  const [msg, setMsg] = useState('');

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setMsg('');
    try {
      await onSubmit(new FormData(e.currentTarget));
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : '请求失败');
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 rounded-2xl border border-[#e8e8e8] bg-white/90 p-5">
      <h2 className="m-0 text-lg font-semibold text-wandor-text">{title}</h2>
      {title === '注册' && (
        <label className="flex flex-col gap-1 text-sm">
          昵称
          <input name="displayName" type="text" maxLength={64} className="rounded-xl border border-[#e0e0e0] px-3 py-2.5" />
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm">
        邮箱
        <input name="email" type="email" required className="rounded-xl border border-[#e0e0e0] px-3 py-2.5" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        密码{title === '注册' ? '（至少 8 位）' : ''}
        <input name="password" type="password" required minLength={8} className="rounded-xl border border-[#e0e0e0] px-3 py-2.5" />
      </label>
      <button
        type="submit"
        className="cursor-pointer rounded-full border-none bg-wandor-dark px-4 py-2.5 font-medium text-[#fafafa] transition-all hover:bg-[#333] active:scale-95"
      >
        {title === '登录' ? '登录' : '创建账号'}
      </button>
      {msg && <p className="m-0 min-h-[1.2em] text-sm text-[#c45c26]">{msg}</p>}
    </form>
  );
}

type AuthPanelProps = {
  onSuccess?: () => void;
};

export default function AuthPanel({ onSuccess }: AuthPanelProps) {
  const { setUser } = useApp();

  const finish = (user: User) => {
    setUser(user);
    onSuccess?.();
  };

  const onLogin = async (fd: FormData) => {
    const data = await api<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: fd.get('email'), password: fd.get('password') }),
    });
    finish(data.user);
  };

  const onRegister = async (fd: FormData) => {
    const data = await api<{ user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: fd.get('email'),
        password: fd.get('password'),
        displayName: fd.get('displayName'),
      }),
    });
    finish(data.user);
  };

  return (
    <div>
      <h2 className="mb-2 text-2xl font-medium text-wandor-text">进入你的英语学习空间</h2>
      <p className="mb-6 text-wandor-muted">
        注册后即可开始每日学习、错词复习，并向学习教练提问。
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <AuthForm title="登录" onSubmit={onLogin} />
        <AuthForm title="注册" onSubmit={onRegister} />
      </div>
    </div>
  );
}
