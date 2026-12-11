import { useState, type ReactElement } from 'react';
import { ContainerProvider } from './app/ContainerContext';
import { RefreshProvider } from './app/RefreshContext';
import { AppShell, type TabKey } from './components/AppShell';
import { PoolPage } from './pages/PoolPage';
import { RoutinesPage } from './pages/RoutinesPage';
import { SettingsPage } from './pages/SettingsPage';
import { StatsPage } from './pages/StatsPage';
import { TodayPage } from './pages/TodayPage';

const PAGES: Record<TabKey, () => ReactElement> = {
  today: TodayPage,
  pool: PoolPage,
  routines: RoutinesPage,
  stats: StatsPage,
  settings: SettingsPage,
};

export function App() {
  const [tab, setTab] = useState<TabKey>('today');
  const Page = PAGES[tab];

  return (
    <ContainerProvider>
      <RefreshProvider>
        <AppShell activeTab={tab} onSelect={setTab}>
          <Page />
        </AppShell>
      </RefreshProvider>
    </ContainerProvider>
  );
}
