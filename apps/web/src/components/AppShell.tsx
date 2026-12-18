import { useState, type ReactNode } from 'react';
import { useReminderSync } from '../app/useReminderSync';
import { DraggableFab } from './DraggableFab';
import { ChatSheet } from './ChatSheet';
import { QuickAddSheet } from './QuickAddSheet';
import { TAB_ICONS } from './TabIcons';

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
  const [chatOpen, setChatOpen] = useState(false);

  useReminderSync();

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>弹性任务清单</h1>
        <div className="header-actions">
          <button type="button" className="header-action header-action-ai" onClick={() => setChatOpen(true)}>
            AI
          </button>
        </div>
      </header>

      <main className="app-main">{children}</main>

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
        <div className="app-tabs-pill">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={tab.key === activeTab ? 'tab tab-active' : 'tab'}
              aria-current={tab.key === activeTab ? 'page' : undefined}
              onClick={() => onSelect(tab.key)}
            >
              <span className="tab-icon">{TAB_ICONS[tab.key]}</span>
              <span className="tab-label">{tab.label}</span>
            </button>
          ))}
        </div>
      </nav>

      <QuickAddSheet open={quickAddOpen} onClose={() => setQuickAddOpen(false)} />
    </div>
  );
}
