import { PRIMARY_TABS, type PrimaryTabKey, type TabKey } from '../app/tabs';
import { TAB_ICONS } from './TabIcons';

export interface DesktopSidebarProps {
  activeTab: TabKey;
  onSelect: (tab: PrimaryTabKey) => void;
  onChat: () => void;
  onQuickAdd: () => void;
}

export function DesktopSidebar({ activeTab, onSelect, onChat, onQuickAdd }: DesktopSidebarProps) {
  return (
    <aside className="app-sidebar">
      {/* 桌面端 .app-header 被隐藏，侧栏补上全站唯一的 h1；手机端 .app-sidebar 是 display:none，不进无障碍树。 */}
      <h1 className="sr-only">弹性任务清单</h1>
      <div className="sidebar-brand">
        <span className="sidebar-mark" aria-hidden="true" />
        <span className="sidebar-brand-text">弹性任务清单</span>
      </div>
      <nav className="sidebar-nav" aria-label="主导航">
        {PRIMARY_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className="sidebar-item"
            aria-label={tab.label}
            title={tab.label}
            aria-current={tab.key === activeTab ? 'page' : undefined}
            onClick={() => onSelect(tab.key)}
          >
            <span className="sidebar-icon">{TAB_ICONS[tab.key]}</span>
            <span className="sidebar-label">{tab.label}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-foot">
        <button type="button" className="sidebar-chat" aria-label="说一句" title="说一句" onClick={onChat}>说一句</button>
        <button type="button" className="sidebar-quick-add" aria-label="记一条" title="记一条" onClick={onQuickAdd}>记一条</button>
      </div>
    </aside>
  );
}
