import { AppShell } from './components/AppShell';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { UniverseProvider, useUniverse } from './context/UniverseContext';
import { ENABLE_PRIVATE_CHAT } from './lib/features';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import { BucketListPage } from './pages/BucketListPage';
import { CalendarPage } from './pages/CalendarPage';
import { ChatPage } from './pages/ChatPage';
import { CheckinPage } from './pages/CheckinPage';
import { DashboardPage } from './pages/DashboardPage';
import { LettersPage } from './pages/LettersPage';
import { MemoriesPage } from './pages/MemoriesPage';
import { MilestonesPage } from './pages/MilestonesPage';
import { NotesPage } from './pages/NotesPage';
import { CreateSpacePage, JoinSpacePage } from './pages/PairingPages';
import { SettingsPage } from './pages/SettingsPage';
import { TodosPage } from './pages/TodosPage';
import { WelcomePage } from './pages/WelcomePage';

function UniverseRouter() {
  const { loading, user, couple, route } = useUniverse();
  const { t } = useLanguage();

  if (loading) {
    return (
      <div className="min-h-dvh text-[var(--text-primary)] flex items-center justify-center px-4">
        <div className="glass-surface rounded-[36px] px-10 py-10 text-center flex flex-col items-center justify-center max-w-xs w-full">
          <img
            src="/assets/aistudio/IMG_20261215_174632_317_87b882da.jpg"
            alt="Our Little Universe Icon"
            className="w-24 h-24 sm:w-28 sm:h-28 object-cover rounded-[28px] shadow-2xl ring-4 ring-white/70 dark:ring-pink-300/30 mb-5 animate-pulse"
          />
          <p className="font-display text-3xl font-semibold">{t.common.appName}</p>
          <p className="text-xs text-[var(--text-secondary)] mt-1.5">{t.common.loadingApp}</p>
        </div>
      </div>
    );
  }

  if (!user) {
    if (route === 'register') return <RegisterPage />;
    if (route === 'login') return <LoginPage />;
    return <WelcomePage />;
  }

  if (!couple) {
    if (route === 'join-space') return <JoinSpacePage />;
    if (route === 'settings') {
      return (
        <AppShell>
          <SettingsPage />
        </AppShell>
      );
    }
    return <CreateSpacePage />;
  }

  const renderPage = () => {
    switch (route) {
      case 'chat':
        return ENABLE_PRIVATE_CHAT ? <ChatPage /> : <DashboardPage />;
      case 'memories':
        return <MemoriesPage />;
      case 'letters':
        return <LettersPage />;
      case 'notes':
        return <NotesPage />;
      case 'milestones':
        return <MilestonesPage />;
      case 'calendar':
        return <CalendarPage />;
      case 'todos':
        return <TodosPage />;
      case 'bucket-list':
        return <BucketListPage />;
      case 'check-in':
        return <CheckinPage />;
      case 'settings':
        return <SettingsPage />;
      case 'dashboard':
      default:
        return <DashboardPage />;
    }
  };

  return <AppShell>{renderPage()}</AppShell>;
}

export default function App() {
  return (
    <LanguageProvider>
      <UniverseProvider>
        <UniverseRouter />
      </UniverseProvider>
    </LanguageProvider>
  );
}
