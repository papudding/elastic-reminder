import { readFileSync } from 'node:fs';
import { createElement, type RefObject } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RefreshButton } from '../src/components/RefreshButton';
import { RefreshErrorNotice } from '../src/components/RefreshErrorNotice';

describe('共用刷新按钮（TC-68）', () => {
  it('默认渲染唯一按钮：文字「刷新」为可访问名称，无原生 disabled 与 aria-label', () => {
    const html = renderToStaticMarkup(createElement(RefreshButton, { busy: false, onRefresh: () => {} }));
    expect(html.match(/<button/g) ?? []).toHaveLength(1);
    expect(html).toContain('type="button"');
    expect(html).toContain('class="app-refresh"');
    expect(html).toContain('<span class="refresh-label">刷新</span>');
    expect(html).toContain('aria-busy="false"');
    expect(html).toContain('aria-disabled="false"');
    expect(html).not.toMatch(/\sdisabled=/);
    expect(html).not.toContain('aria-label=');
    expect(html).not.toContain('refresh-spinner');
  });

  it('忙碌时输出 aria 状态与转圈，文字仍为「刷新」且保持可聚焦', () => {
    const html = renderToStaticMarkup(createElement(RefreshButton, { busy: true, onRefresh: () => {} }));
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toMatch(/\sdisabled=/);
    expect(html).toContain('refresh-label');
    expect(html).toContain('刷新');
    expect(html).toContain('refresh-spinner');
    expect(html).toContain('aria-hidden="true"');
  });

  it('.app-top-actions 中刷新按钮排在 AI 之前', () => {
    const shell = readFileSync(new URL('../src/components/AppShell.tsx', import.meta.url), 'utf8');
    const start = shell.indexOf('className="app-top-actions"');
    expect(start).toBeGreaterThan(-1);
    const refreshIndex = shell.indexOf('<RefreshButton', start);
    const aiIndex = shell.indexOf('header-action-ai', start);
    expect(refreshIndex).toBeGreaterThan(start);
    expect(aiIndex).toBeGreaterThan(refreshIndex);
  });
});

describe('刷新失败提示条（TC-68）', () => {
  const afterRef: RefObject<HTMLElement | null> = { current: null };

  it('空消息或全空白不渲染节点', () => {
    expect(renderToStaticMarkup(createElement(RefreshErrorNotice, { message: null, afterRef }))).toBe('');
    expect(renderToStaticMarkup(createElement(RefreshErrorNotice, { message: '   ', afterRef }))).toBe('');
  });

  it('非空消息输出 role="alert" 与可见错误条类', () => {
    const html = renderToStaticMarkup(
      createElement(RefreshErrorNotice, { message: '连不上服务端', afterRef }),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('class="notice notice-error refresh-error"');
    expect(html).toContain('连不上服务端');
  });
});

describe('七个页面都接入共用刷新（静态接线守护）', () => {
  const pages = [
    'TodayPage',
    'PoolPage',
    'SchedulePage',
    'RoutinesPage',
    'StatsPage',
    'SettingsPage',
    'AdminPage',
  ];

  it.each(pages)('%s 使用读锁、登记刷新处理器并渲染错误条', (page) => {
    const source = readFileSync(new URL(`../src/pages/${page}.tsx`, import.meta.url), 'utf8');
    expect(source).toContain('useTabRead');
    expect(source).toContain('useRegisterRefresh');
    expect(source).toContain('RefreshErrorNotice');
  });

  it('日程与统计的参数变更走待补读通道，并在写入状态与错误条前拦截旧参数响应', () => {
    const schedule = readFileSync(new URL('../src/pages/SchedulePage.tsx', import.meta.url), 'utf8');
    const stats = readFileSync(new URL('../src/pages/StatsPage.tsx', import.meta.url), 'utf8');
    for (const source of [schedule, stats]) {
      expect(source).toContain('useTabLatestRead');
      expect(source).toContain('runLatestRead');
    }
    expect(schedule).toContain('latestDateRef.current !== date');
    expect(schedule).toContain('latestDateRef.current !== failedDate');
    expect(stats).toContain('latestRangeRef.current !== range');
    expect(stats).toContain('latestRangeRef.current !== failedRange');
  });
});
