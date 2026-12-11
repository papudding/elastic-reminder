import { useState, type ReactElement } from 'react';
import { AppShell, type TabKey } from './components/AppShell';
import { PoolPage } from './pages/PoolPage';
import { RoutinesPage } from './pages/RoutinesPage';
import { SettingsPage } from './pages/SettingsPage';
import { TodayPage } from './pages/TodayPage';

const PAGES: Record<TabKey, () => ReactElement> = {
  today: TodayPage,
  pool: PoolPage,
  routines: RoutinesPage,
  settings: SettingsPage,
};

export function App() {
  const [tab, setTab] = useState<TabKey>('today');
  const Page = PAGES[tab];

  return (
    <AppShell activeTab={tab} onSelect={setTab}>
      <Page />
    </AppShell>
  );
}
