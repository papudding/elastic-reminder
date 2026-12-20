import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../src/styles/desktop.css', import.meta.url), 'utf8');
const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');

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
  if (depth !== 0) throw new Error('desktop.css 花括号不配对');
  return blocks;
}

const top = blocksOf(css);
const mediaBlocks = top.filter((block) => block.prelude.startsWith('@media'));
const breakpoints = [...new Set(mediaBlocks.map((block) => block.prelude))].sort();
const block1024 = mediaBlocks
  .filter((block) => block.prelude === '@media (min-width: 1024px)')
  .map((block) => block.body)
  .join('\n');

function selectorsWith(declaration: RegExp, blockBody: string): string[] {
  return blocksOf(blockBody)
    .filter((rule) => declaration.test(rule.body.replace(/\s+/g, ' ')))
    .flatMap((rule) => rule.prelude.split(','))
    .map((selector) => selector.trim());
}

describe('桌面响应式规则', () => {
  it('桌面样式在全局样式之后导入', () => {
    expect(main.indexOf('styles/desktop.css')).toBeGreaterThan(main.indexOf('styles/global.css'));
  });

  it('顶层断点只有 1024 与 1280 两个', () => {
    expect(breakpoints).toEqual(['@media (min-width: 1024px)', '@media (min-width: 1280px)']);
  });

  it('媒体外只留 :root 布局属性与 display: none 的隐藏规则', () => {
    const plain = top.filter((block) => !block.prelude.startsWith('@media'));
    expect(plain.map((block) => block.prelude)).toContain(':root');
    for (const block of plain) {
      if (block.prelude === ':root') {
        const declarations = block.body.split(';').map((part) => part.trim()).filter(Boolean);
        expect(declarations.length).toBeGreaterThan(0);
        for (const declaration of declarations) {
          expect(declaration).toMatch(/^--[a-z0-9-]+\s*:\s*.+$/i);
        }
      } else {
        expect(block.body.replace(/\s+/g, ' ').trim()).toMatch(/^display:\s*none;?$/);
      }
    }
  });

  it('桌面壳隐藏手机导航且保留侧栏基础规则', () => {
    expect(css).toMatch(/\.app-sidebar\s*\{\s*display:\s*none/);
  });

  it('1024 块隐藏 .app-header、.app-tabs 与 .fab，并显示 .app-sidebar', () => {
    expect(selectorsWith(/display:\s*none/, block1024)).toEqual(
      expect.arrayContaining(['.app-header', '.app-tabs', '.fab']),
    );
    expect(selectorsWith(/display:\s*flex/, block1024)).toContain('.app-sidebar');
  });

  it('侧栏未选中项用 ink-2，不再用对比度不足的 muted', () => {
    const baseRule = blocksOf(block1024).find(
      (rule) => rule.prelude === '.sidebar-item' && /height:\s*44px/.test(rule.body),
    );
    expect(baseRule).toBeDefined();
    const declarations = baseRule?.body.replace(/\s+/g, ' ') ?? '';
    expect(declarations).toContain('color: var(--ink-2)');
    expect(declarations).not.toContain('color: var(--muted)');
  });

  it('桌面今日时间线随视口拉长，不再只露出 6 小时高的聚焦视口', () => {
    const rule = blocksOf(block1024).find(
      (item) => item.prelude === '.page-today .today-rail .timeline-focus',
    );
    const maxHeight = rule?.body
      .match(/max-height:\s*([^;]+)/)?.[1]
      ?.replace(/\s+/g, ' ')
      .trim();
    expect(maxHeight).toBe('max(var(--timeline-focus-height), calc(100dvh - 96px))');
  });
});
