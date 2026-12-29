import { lazy, Suspense } from 'react';
import { AppShell } from './components/AppShell';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { UniverseProvider, useUniverse } from './context/UniverseContext';
import { ENABLE_PRIVATE_CHAT } from './lib/features';

function lazyNamed<T extends Record<string, React.ComponentType>>(
  loader: () => Promise<T>,
  exportName: keyof T
) {
  return lazy(async () => {
    const mod = await loader();
    return { default: mod[exportName] };
  });
}

const WelcomePage = lazyNamed(() => import('./pages/WelcomePage'), 'WelcomePage');
const LoginPage = lazyNamed(() => import('./pages/AuthPages'), 'LoginPage');
const RegisterPage = lazyNamed(() => import('./pages/AuthPages'), 'RegisterPage');
const CreateSpacePage = lazyNamed(() => import('./pages/PairingPages'), 'CreateSpacePage');
const JoinSpacePage = lazyNamed(() => import('./pages/PairingPages'), 'JoinSpacePage');
const DashboardPage = lazyNamed(() => import('./pages/DashboardPage'), 'DashboardPage');
const ChatPage = lazyNamed(() => import('./pages/ChatPage'), 'ChatPage');
const MemoriesPage = lazyNamed(() => import('./pages/MemoriesPage'), 'MemoriesPage');
const LettersPage = lazyNamed(() => import('./pages/LettersPage'), 'LettersPage');
const NotesPage = lazyNamed(() => import('./pages/NotesPage'), 'NotesPage');
const MilestonesPage = lazyNamed(() => import('./pages/MilestonesPage'), 'MilestonesPage');
const CalendarPage = lazyNamed(() => import('./pages/CalendarPage'), 'CalendarPage');
const TodosPage = lazyNamed(() => import('./pages/TodosPage'), 'TodosPage');
const BucketListPage = lazyNamed(() => import('./pages/BucketListPage'), 'BucketListPage');
const CheckinPage = lazyNamed(() => import('./pages/CheckinPage'), 'CheckinPage');
const SettingsPage = lazyNamed(() => import('./pages/SettingsPage'), 'SettingsPage');

function SplashLoader({ appName, loadingText }: { appName: string; loadingText: string }) {
  return (
    <div className="min-h-dvh text-[var(--text-primary)] flex items-center justify-center px-4">
      <div className="glass-surface rounded-[36px] px-10 py-10 text-center flex flex-col items-center justify-center max-w-xs w-full">
        <img
          src="/assets/aistudio/IMG_20261215_174632_317_87b882da.jpg"
          alt="Our Little Universe Icon"
          className="w-24 h-24 sm:w-28 sm:h-28 object-cover rounded-[28px] shadow-2xl ring-4 ring-white/70 dark:ring-pink-300/30 mb-5 animate-pulse"
        />
        <p className="font-display text-3xl font-semibold">{appName}</p>
        <p className="text-xs text-[var(--text-secondary)] mt-1.5">{loadingText}</p>
      </div>
    </div>
  );
}

function PageFallback() {
  return (
    <div className="flex items-center justify-center py-20 px-4">
      <div className="glass-subtle rounded-2xl px-6 py-4 flex items-center gap-3 text-sm text-[var(--text-secondary)]">
        <span className="w-2.5 h-2.5 rounded-full bg-pink-400 animate-ping" />
        <span>Loading...</span>
      </div>
    </div>
  );
}

function UniverseRouter() {
  const { loading, user, couple, route } = useUniverse();
  const { t } = useLanguage();

  if (loading) {
    return <SplashLoader appName={t.common.appName} loadingText={t.common.loadingApp} />;
  }

  if (!user) {
    const view =
      route === 'register' ? (
        <RegisterPage />
      ) : route === 'login' ? (
        <LoginPage />
      ) : (
        <WelcomePage />
      );
    return (
      <Suspense fallback={<SplashLoader appName={t.common.appName} loadingText={t.common.loadingApp} />}>
        {view}
      </Suspense>
    );
  }

  if (!couple) {
    if (route === 'join-space') {
      return (
        <Suspense fallback={<PageFallback />}>
          <JoinSpacePage />
        </Suspense>
      );
    }
    if (route === 'settings') {
      return (
        <AppShell>
          <Suspense fallback={<PageFallback />}>
            <SettingsPage />
          </Suspense>
        </AppShell>
      );
    }
    return (
      <Suspense fallback={<PageFallback />}>
        <CreateSpacePage />
      </Suspense>
    );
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

  return (
    <AppShell>
      <Suspense fallback={<PageFallback />}>{renderPage()}</Suspense>
    </AppShell>
  );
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
