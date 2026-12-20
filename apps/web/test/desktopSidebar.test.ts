import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DesktopSidebar } from '../src/components/DesktopSidebar';
import { PRIMARY_TABS } from '../src/app/tabs';

function render(activeTab: 'today' | 'schedule' = 'today'): string {
  return renderToStaticMarkup(
    createElement(DesktopSidebar, {
      activeTab,
      onSelect: () => {},
      onChat: () => {},
      onQuickAdd: () => {},
    }),
  );
}

function buttonTag(html: string, className: string): string {
  const tag = html.match(new RegExp(`<button[^>]*class="${className}"[^>]*>`));
  if (tag === null) throw new Error(`找不到 .${className} 按钮`);
  return tag[0];
}

function navButtonTag(html: string, label: string): string {
  const tag = html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`));
  if (tag === null) throw new Error(`找不到 ${label} 导航按钮`);
  return tag[0];
}

describe('桌面侧栏', () => {
  it('六个主导航都有文字，且只标记一个当前页', () => {
    const html = render();
    expect(PRIMARY_TABS).toHaveLength(6);
    for (const tab of PRIMARY_TABS) expect(html).toContain(tab.label);
    expect(html.match(/aria-current="page"/g) ?? []).toHaveLength(1);
    expect(html).toContain('aria-current="page"');
  });

  it('有说一句与记一条两个入口', () => {
    const html = render('schedule');
    expect(html).toContain('说一句');
    expect(html).toContain('记一条');
  });

  it('六个主导航按钮都有 aria-label 与 title，标签在 .sidebar-label 里，当前页跟着 activeTab 走', () => {
    const html = render('schedule');
    for (const tab of PRIMARY_TABS) {
      expect(navButtonTag(html, tab.label)).toContain(`title="${tab.label}"`);
      expect(html).toContain(`<span class="sidebar-label">${tab.label}</span>`);
    }
    const current = html.match(/<button[^>]*aria-current="page"[^>]*>/g) ?? [];
    expect(current).toHaveLength(1);
    expect(current[0]).toContain('aria-label="日程"');
  });

  it('桌面侧栏提供视觉隐藏的 h1', () => {
    const html = render();
    expect(html.match(/<h1\b/g) ?? []).toHaveLength(1);
    expect(html).toContain('<h1 class="sr-only">弹性任务清单</h1>');
  });

  it('底部两个入口都有 aria-label 与 title，文字不套用会被隐藏的 .sidebar-label', () => {
    const html = render();
    const chat = buttonTag(html, 'sidebar-chat');
    expect(chat).toContain('aria-label="说一句"');
    expect(chat).toContain('title="说一句"');
    const quickAdd = buttonTag(html, 'sidebar-quick-add');
    expect(quickAdd).toContain('aria-label="记一条"');
    expect(quickAdd).toContain('title="记一条"');

    const foot = html.slice(html.indexOf('class="sidebar-foot"'));
    expect(foot).not.toContain('sidebar-label');
  });
});
