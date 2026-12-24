import { useState, type ReactNode } from 'react';
import { PRIMARY_TABS, type TabKey } from '../app/tabs';
import { useReminderSync } from '../app/useReminderSync';
import { useRefreshButton } from '../app/RefreshContext';
import { DesktopSidebar } from './DesktopSidebar';
import { DraggableFab } from './DraggableFab';
import { ChatSheet } from './ChatSheet';
import { QuickAddSheet } from './QuickAddSheet';
import { RefreshButton } from './RefreshButton';
import { TAB_ICONS } from './TabIcons';

export type { TabKey } from '../app/tabs';

interface AppShellProps {
  activeTab: TabKey;
  onSelect: (tab: TabKey) => void;
  children: ReactNode;
}

export function AppShell({ activeTab, onSelect, children }: AppShellProps) {
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const { busy, refresh } = useRefreshButton(activeTab);

  useReminderSync();

  return (
    <div className="app-shell">
      {/* DOM 顺序在最前：手机端刷新 → AI → 正文，桌面端刷新 → 6 导航 → 页面正文。 */}
      <div className="app-top-actions">
        <RefreshButton busy={busy} onRefresh={refresh} />
        <button type="button" className="header-action header-action-ai" onClick={() => setChatOpen(true)}>
          AI
        </button>
      </div>

      <DesktopSidebar
        activeTab={activeTab}
        onSelect={onSelect}
        onChat={() => setChatOpen(true)}
        onQuickAdd={() => setQuickAddOpen(true)}
      />

      <header className="app-header">
        <h1>弹性任务清单</h1>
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
          {PRIMARY_TABS.map((tab) => (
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
