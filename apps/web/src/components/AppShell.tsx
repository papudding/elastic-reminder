import type { ReactNode } from 'react';
import { QuickAddFab } from './QuickAddFab';

export type TabKey = 'today' | 'pool' | 'routines' | 'settings';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'today', label: '今日' },
  { key: 'pool', label: '任务库' },
  { key: 'routines', label: '固定项' },
  { key: 'settings', label: '设置' },
];

interface AppShellProps {
  activeTab: TabKey;
  onSelect: (tab: TabKey) => void;
  children: ReactNode;
}

export function AppShell({ activeTab, onSelect, children }: AppShellProps) {
  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>弹性任务清单</h1>
      </header>

      <main className="app-main">{children}</main>

      <QuickAddFab />

      <nav className="app-tabs" aria-label="主导航">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={tab.key === activeTab ? 'tab tab-active' : 'tab'}
            aria-current={tab.key === activeTab ? 'page' : undefined}
            onClick={() => onSelect(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
