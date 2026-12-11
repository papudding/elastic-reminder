import { useState, type ReactNode } from 'react';
import { useReviewScheduler } from '../app/useReviewScheduler';
import { QuickAddSheet } from './QuickAddSheet';
import { SaySheet } from './SaySheet';

export type TabKey = 'today' | 'pool' | 'routines' | 'stats' | 'settings';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'today', label: '今日' },
  { key: 'pool', label: '任务库' },
  { key: 'routines', label: '固定项' },
  { key: 'stats', label: '统计' },
  { key: 'settings', label: '设置' },
];

interface AppShellProps {
  activeTab: TabKey;
  onSelect: (tab: TabKey) => void;
  children: ReactNode;
}

export function AppShell({ activeTab, onSelect, children }: AppShellProps) {
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [sayOpen, setSayOpen] = useState(false);
  useReviewScheduler();

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>弹性任务清单</h1>
      </header>

      <main className="app-main">{children}</main>

      <button type="button" className="fab fab-secondary" aria-label="说一句" onClick={() => setSayOpen(true)}>
        说
      </button>

      <button type="button" className="fab" aria-label="快速加任务" onClick={() => setQuickAddOpen(true)}>
        +
      </button>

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

      <QuickAddSheet open={quickAddOpen} onClose={() => setQuickAddOpen(false)} />
      <SaySheet open={sayOpen} onClose={() => setSayOpen(false)} />
    </div>
  );
}
