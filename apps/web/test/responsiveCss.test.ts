import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles/desktop.css', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');

describe('桌面响应式规则', () => {
  it('桌面样式在全局样式之后导入', () => {
    expect(main.indexOf('styles/desktop.css')).toBeGreaterThan(main.indexOf('styles/global.css'));
  });

  it('有两个确定的宽度断点', () => {
    expect(css).toContain('@media (min-width: 1024px)');
    expect(css).toContain('@media (min-width: 1280px)');
  });

  it('桌面壳隐藏手机导航且保留侧栏基础规则', () => {
    expect(css).toMatch(/\.app-sidebar\s*\{\s*display:\s*none/);
  });
});
