import { useEffect, useState, type ReactElement } from 'react';
import { registerNavigate } from './app/nav';
import { ContainerProvider } from './app/ContainerContext';
import { LoadingProvider } from './app/LoadingContext';
import { RefreshProvider, TabScope } from './app/RefreshContext';
import { ToastProvider } from './app/ToastContext';
import { AppShell, type TabKey } from './components/AppShell';
import { AdminPage } from './pages/AdminPage';
import { PoolPage } from './pages/PoolPage';
import { SchedulePage } from './pages/SchedulePage';
import { RoutinesPage } from './pages/RoutinesPage';
import { SettingsPage } from './pages/SettingsPage';
import { StatsPage } from './pages/StatsPage';
import { TodayPage } from './pages/TodayPage';

const PAGES: Record<TabKey, () => ReactElement> = {
  today: TodayPage,
  pool: PoolPage,
  schedule: SchedulePage,
  routines: RoutinesPage,
  stats: StatsPage,
  settings: SettingsPage,
  admin: AdminPage,
};

export function App() {
  const [tab, setTab] = useState<TabKey>('today');
  // 页签第一次点开才挂载，之后一直留着：切回来是本地状态，不用重新等一遍数据。
  const [mounted, setMounted] = useState<TabKey[]>(['today']);

  const select = (next: TabKey): void => {
    setTab(next);
    setMounted((prev) => (prev.includes(next) ? prev : [...prev, next]));
    // 页签之间共用一个滚动容器，切过去别停在上一个页签的位置。
    window.scrollTo({ top: 0 });
    // 页面保活后不会自己重读；广播一次，让目标页面在后台补数据（不挡渲染）。
    window.dispatchEvent(new CustomEvent('app:tab-shown', { detail: next }));
  };

  useEffect(() => {
    registerNavigate((next) => select(next as TabKey));
    return () => registerNavigate(null);
  });

  return (
    <ContainerProvider>
      <LoadingProvider>
      <RefreshProvider>
        <ToastProvider>
          <AppShell activeTab={tab} onSelect={select}>
            {mounted.map((key) => {
              const Page = PAGES[key];
              const active = key === tab;
              return (
                <div key={key} className={active ? 'page-slot is-active' : 'page-slot'} hidden={!active}>
                  <TabScope tab={key}>
                    <Page />
                  </TabScope>
                </div>
              );
            })}
          </AppShell>
        </ToastProvider>
      </RefreshProvider>
      </LoadingProvider>
    </ContainerProvider>
  );
}
