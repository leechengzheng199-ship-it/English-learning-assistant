import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, type User } from '@/lib/api';

type AppContextValue = {
  user: User | null;
  authReady: boolean;
  studyMode: string | null;
  setUser: (user: User | null) => void;
  setStudyMode: (mode: string | null) => void;
  logout: () => Promise<void>;
};

const AppContext = createContext<AppContextValue | null>(null);

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [studyMode, setStudyMode] = useState<string | null>(null);

  useEffect(() => {
    api<{ user: User }>('/api/auth/me')
      .then((data) => setUser(data.user))
      .catch(() => setUser(null))
      .finally(() => setAuthReady(true));
  }, []);

  const logout = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST', body: '{}' });
    setUser(null);
    setStudyMode(null);
  }, []);

  return (
    <AppContext.Provider
      value={{ user, authReady, studyMode, setUser, setStudyMode, logout }}
    >
      {children}
    </AppContext.Provider>
  );
}
