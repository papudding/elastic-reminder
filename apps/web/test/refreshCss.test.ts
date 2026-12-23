import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const desktopSource = readFileSync(new URL('../src/styles/desktop.css', import.meta.url), 'utf8');
const desktopCss = desktopSource.replace(/\/\*[\s\S]*?\*\//g, '');
const globalCss = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8');

interface CssBlock {
  prelude: string;
  body: string;
}

function blocksOf(text: string): CssBlock[] {
  const blocks: CssBlock[] = [];
  let depth = 0;
  let prelude = '';
  let body = '';
  for (const char of text) {
    if (depth === 0) {
      if (char === '{') {
        depth = 1;
        body = '';
      } else {
        prelude += char;
      }
      continue;
    }
    if (char === '{') {
      depth += 1;
      body += char;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        blocks.push({ prelude: prelude.trim().replace(/\s+/g, ' '), body });
        prelude = '';
        body = '';
      } else {
        body += char;
      }
    } else {
      body += char;
    }
  }
  if (depth !== 0) throw new Error('CSS 花括号不配对');
  return blocks;
}

const top = blocksOf(desktopCss);
const mediaBlocks = top.filter((block) => block.prelude.startsWith('@media'));
const block1024 = mediaBlocks
  .filter((block) => block.prelude === '@media (min-width: 1024px)')
  .map((block) => block.body)
  .join('\n');
const block1280 = mediaBlocks
  .filter((block) => block.prelude === '@media (min-width: 1280px)')
  .map((block) => block.body)
  .join('\n');

function normalizedBody(block: string, selector: string): string {
  return blocksOf(block)
    .filter((rule) => rule.prelude.split(',').map((part) => part.trim()).includes(selector))
    .map((rule) => rule.body.replace(/\s+/g, ' ').trim())
    .join(' ');
}

describe('刷新入口与侧栏滚动模型（TC-70）', () => {
  it('顶层断点仍只有 1024 与 1280', () => {
    const breakpoints = [...new Set(mediaBlocks.map((block) => block.prelude))].sort();
    expect(breakpoints).toEqual(['@media (min-width: 1024px)', '@media (min-width: 1280px)']);
  });

  it('.app-sidebar 桌面块改为 overflow: hidden 且层级降到 3', () => {
    const body = normalizedBody(block1024, '.app-sidebar');
    expect(body).toMatch(/overflow:\s*hidden/);
    expect(body).toMatch(/z-index:\s*3/);
  });

  it('.sidebar-nav 在 1024 块内成为独立滚动区并为焦点环留白', () => {
    const body = normalizedBody(block1024, '.sidebar-nav');
    expect(body).toMatch(/overflow-y:\s*auto/);
    expect(body).toMatch(/min-height:\s*0/);
    expect(body).toMatch(/padding-inline:\s*4px/);
    expect(body).toMatch(/margin-inline:\s*-4px/);
    expect(body).toMatch(/padding-block:\s*4px/);
  });

  it('.app-top-actions 桌面隐藏 AI，刷新按钮固定在侧栏顶部', () => {
    const ai = normalizedBody(block1024, '.app-top-actions .header-action-ai');
    expect(ai).toMatch(/display:\s*none/);
    const refresh = normalizedBody(block1024, '.app-refresh');
    expect(refresh).toMatch(/position:\s*fixed/);
    expect(refresh).toMatch(/left:\s*12px/);
    expect(refresh).toMatch(/top:\s*calc\(22px \+ 44px \+ var\(--refresh-desktop-gap\)\)/);
    expect(refresh).toMatch(/width:\s*calc\(var\(--desktop-sidebar-compact\) - 24px\)/);
    expect(refresh).toMatch(/height:\s*var\(--refresh-desktop-height\)/);
    const expanded = normalizedBody(block1280, '.app-refresh');
    expect(expanded).toMatch(/width:\s*calc\(var\(--desktop-sidebar\) - 24px\)/);
    expect(expanded).toMatch(/font-size:\s*14px/);
  });

  it('桌面刷新失败条粘在模块顶部 16px；移动端粘性规则与布局变量在全局样式', () => {
    expect(normalizedBody(block1024, '.notice.refresh-error')).toMatch(/top:\s*16px/);
    expect(globalCss).toContain('--refresh-mobile-width: 44px;');
    expect(globalCss).toContain('--refresh-mobile-gap: 12px;');
    expect(globalCss).toContain('--app-header-min-height: 51.6px;');
    expect(globalCss).toMatch(/\.notice\.refresh-error\s*\{[^}]*position:\s*sticky/s);
    expect(globalCss).toMatch(/\.app-top-actions\s*\{[^}]*position:\s*fixed/s);
    expect(globalCss).toMatch(/@media \(hover: hover\)\s*\{\s*\.app-refresh:hover/s);
  });

  it('新增刷新样式不引入裸色值', () => {
    expect(desktopCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(desktopCss).not.toMatch(/\brgba?\(/);
    const start = globalCss.indexOf('/* ---------- 共用刷新入口');
    const end = globalCss.indexOf('/* ---------- 悬浮快加', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const section = globalCss.slice(start, end);
    expect(section).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(section).not.toMatch(/\brgba?\(/);
    const noticeStart = globalCss.indexOf('.notice.refresh-error {');
    const notice = globalCss.slice(noticeStart, globalCss.indexOf('}', noticeStart));
    expect(notice).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(notice).not.toMatch(/\brgba?\(/);
  });
});
