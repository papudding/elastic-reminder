import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8');

function blockOf(selector: string): string {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`missing selector ${selector}`);
  const end = css.indexOf('}', start);
  return css.slice(start, end);
}

describe('设计令牌', () => {
  const root = blockOf(':root {');

  it.each([
    ['--paper', '#f7f2e8'],
    ['--surface', '#fffdf7'],
    ['--ink', '#1f1b15'],
    ['--ink-2', '#4a4339'],
    ['--muted', '#8b8172'],
    ['--line', '#e6ddcb'],
    ['--line-strong', '#d5c9b3'],
    ['--accent', '#a34a24'],
    ['--accent-soft', '#f0ddcd'],
    ['--ok', '#4d6647'],
    ['--danger', '#9c2f20'],
    ['--radius-card', '10px'],
    ['--radius-pill', '32px'],
    ['--ok-soft', '#dfe6d8'],
    ['--danger-soft', '#f3ded9'],
    ['--type-title', '34px'],
    ['--type-subtitle', '20px'],
    ['--type-card-title', '17px'],
    ['--type-body', '12px'],
    ['--type-meta', '11px'],
    ['--type-label', '10px'],
  ])('%s = %s', (name, value) => {
    expect(root).toContain(`${name}: ${value};`);
  });

  it('卡片无投影且圆角取自令牌', () => {
    const card = blockOf('.card {');
    expect(card).toContain('border: 1px solid var(--line);');
    expect(card).toContain('border-radius: var(--radius-card);');
    expect(card).toContain('box-shadow: none;');
  });

  it('主按钮用柿色', () => {
    const primary = blockOf('.btn-primary {');
    expect(primary).toContain('background: var(--accent);');
  });

  it('进度条是三像素发丝条', () => {
    const track = blockOf('.progress-line-track {');
    expect(track).toContain('height: 3px;');
  });
});
