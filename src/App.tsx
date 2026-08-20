import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider } from '@/context/AppContext';
import AppShell from '@/components/layout/AppShell';
import RequireAuth from '@/components/layout/RequireAuth';
import HomePage from '@/pages/HomePage';
import LoginPage from '@/pages/LoginPage';
import BanksPage from '@/pages/BanksPage';
import TodayPage from '@/pages/TodayPage';
import WordsPage from '@/pages/WordsPage';
import WrongPage from '@/pages/WrongPage';
import ProgressPage from '@/pages/ProgressPage';
import StudyPage from '@/pages/StudyPage';
import CoachPage from '@/pages/CoachPage';

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/banks"
              element={
                <RequireAuth>
                  <BanksPage />
                </RequireAuth>
              }
            />
            <Route
              path="/today"
              element={
                <RequireAuth>
                  <TodayPage />
                </RequireAuth>
              }
            />
            <Route
              path="/words"
              element={
                <RequireAuth>
                  <WordsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/wrong"
              element={
                <RequireAuth>
                  <WrongPage />
                </RequireAuth>
              }
            />
            <Route
              path="/progress"
              element={
                <RequireAuth>
                  <ProgressPage />
                </RequireAuth>
              }
            />
            <Route
              path="/study"
              element={
                <RequireAuth>
                  <StudyPage />
                </RequireAuth>
              }
            />
            <Route
              path="/coach"
              element={
                <RequireAuth>
                  <CoachPage />
                </RequireAuth>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
