import { useState, type ReactNode } from 'react';
import { useReminderSync } from '../app/useReminderSync';
import { useLoading } from '../app/LoadingContext';
import { DraggableFab } from './DraggableFab';
import { ChatSheet } from './ChatSheet';
import { QuickAddSheet } from './QuickAddSheet';
import { SaySheet } from './SaySheet';

export type TabKey = 'today' | 'pool' | 'schedule' | 'routines' | 'stats' | 'settings' | 'admin';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'today', label: '今日' },
  { key: 'pool', label: '任务库' },
  { key: 'schedule', label: '日程' },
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
  const [chatOpen, setChatOpen] = useState(false);
  const { busy } = useLoading();
  useReminderSync();

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>弹性任务清单</h1>
        <div className="header-actions">
          <button type="button" className="header-action" onClick={() => setSayOpen(true)}>
            说一句
          </button>
          <button type="button" className="header-action header-action-ai" onClick={() => setChatOpen(true)}>
            AI
          </button>
        </div>
      </header>

      <main className="app-main">{children}</main>
      {busy && (
        <div className="busy-overlay" role="status" aria-live="polite">
          <span className="spinner" />
          <span className="busy-text">处理中…</span>
        </div>
      )}

      {/* FR-92：只在今天和任务库显示，别盖住设置页的输入框。 */}
      {(activeTab === 'today' || activeTab === 'pool') && (
        <DraggableFab onClick={() => setQuickAddOpen(true)} />
      )}

      <ChatSheet
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        onChanged={() => window.dispatchEvent(new CustomEvent('elastic:refresh'))}
      />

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
