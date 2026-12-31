import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { emptyTaskDraft } from '../src/app/taskDraft';
import { TaskFormFields } from '../src/components/TaskFormFields';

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
const breakpoints = [...new Set(mediaBlocks.map((block) => block.prelude))].sort();
const block1024 = mediaBlocks
  .filter((block) => block.prelude === '@media (min-width: 1024px)')
  .map((block) => block.body)
  .join('\n');
const rules1024 = blocksOf(block1024);
const root = top.find((block) => block.prelude === ':root');

function declarationsOf(body: string): string {
  return body.replace(/\s+/g, ' ').trim();
}

function rulesWithSelector(selector: string): CssBlock[] {
  return rules1024.filter((rule) =>
    rule.prelude
      .split(',')
      .map((part) => part.trim())
      .includes(selector),
  );
}

function bodyOf(selector: string): string {
  return rulesWithSelector(selector)
    .map((rule) => declarationsOf(rule.body))
    .join(' ');
}

function globalBlock(selector: string): string {
  const start = globalCss.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`missing global rule ${selector}`);
  const end = globalCss.indexOf('}', start);
  return globalCss.slice(start, end);
}

describe('任务库桌面端「记一条」表单布局（TC-01 / TC-02 / TC-03）', () => {
  it('TC-01：顶层断点仍只有 1024 与 1280，新增规则不引入裸色值', () => {
    expect(breakpoints).toEqual(['@media (min-width: 1024px)', '@media (min-width: 1280px)']);
    expect(desktopCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(desktopCss).not.toMatch(/\brgba?\(/);
  });

  it('TC-01：global.css 的 .add-form 仍为单列并保留 2px 下边距', () => {
    const addForm = globalBlock('.add-form');
    expect(addForm).not.toMatch(/display:\s*grid/);
    expect(globalBlock('.add-form .field:last-of-type')).toContain('margin-bottom: 2px;');
  });

  it('TC-02：:root 定义 4 个桌面表单布局变量', () => {
    expect(root).toBeDefined();
    const declarations = root?.body.replace(/\s+/g, ' ') ?? '';
    expect(declarations).toContain('--desktop-form-max: 756px;');
    expect(declarations).toContain('--desktop-form-control: 36px;');
    expect(declarations).toContain('--desktop-form-column-gap: 16px;');
    expect(declarations).toContain('--desktop-form-row-gap: 4px;');
    expect(756).toBeLessThan(984);
  });

  it('TC-02：1024 块内 .add-form 受限宽度、左对齐、两列网格', () => {
    const body = bodyOf('.add-form');
    expect(body).toMatch(/display:\s*grid/);
    expect(body).toMatch(/grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
    expect(body).toMatch(/column-gap:\s*var\(--desktop-form-column-gap\)/);
    expect(body).toMatch(/row-gap:\s*var\(--desktop-form-row-gap\)/);
    expect(body).toMatch(/align-items:\s*start/);
    expect(body).toMatch(/width:\s*100%/);
    expect(body).toMatch(/max-width:\s*var\(--desktop-form-max\)/);
    expect(body).toMatch(/margin-top:\s*8px/);
    expect(body).toMatch(/padding-block:\s*8px/);
    expect(body).not.toMatch(/margin-inline:\s*auto/);
  });

  it('TC-03：标题与标签占整行，操作区落在第 5 行右列而非整行', () => {
    const fullRow = rules1024.find((rule) => {
      const selectors = rule.prelude.split(',').map((part) => part.trim());
      return (
        selectors.includes('.add-form > .input') &&
        selectors.includes('.add-form > div.field') &&
        /grid-column:\s*1 \/ -1/.test(declarationsOf(rule.body))
      );
    });
    expect(fullRow).toBeDefined();
    const actions = bodyOf('.add-form > .card-actions');
    expect(actions).toMatch(/align-self:\s*end/);
    expect(actions).toMatch(/justify-content:\s*flex-end/);
    expect(actions).toMatch(/margin:\s*0/);
    expect(actions).toMatch(/padding-top:\s*0/);
    expect(actions).toMatch(/border-top:\s*none/);
    expect(actions).not.toMatch(/grid-column/);
    expect(bodyOf('.add-form > .field:last-of-type')).toMatch(/margin-bottom:\s*0/);
  });

  it('TC-03：字段紧凑间距、标签行高与控件高度按规格落地', () => {
    expect(bodyOf('.add-form .field')).toMatch(/gap:\s*4px/);
    expect(bodyOf('.add-form .field > span')).toMatch(/line-height:\s*1\.3/);
    expect(bodyOf('.add-form > .row > .muted')).toMatch(/line-height:\s*1\.3/);
    expect(bodyOf('.add-form > .row > .muted')).toMatch(/font-size:\s*12px/);
    expect(bodyOf('.add-form > .row')).toMatch(/flex-direction:\s*column/);
    expect(bodyOf('.add-form > .row')).toMatch(/flex-wrap:\s*nowrap/);
    expect(bodyOf('.add-form > .row')).toMatch(/gap:\s*4px/);
    expect(bodyOf('.add-form > .row > .input')).toMatch(/flex:\s*0 0 auto/);
    expect(bodyOf('.add-form > .row > .input')).toMatch(/width:\s*100%/);
    expect(bodyOf('.add-form .input')).toMatch(/min-height:\s*var\(--desktop-form-control\)/);
    expect(bodyOf('.add-form .input')).toMatch(/padding-block:\s*4px/);
    expect(bodyOf('.add-form .tag-editor')).toMatch(/min-height:\s*var\(--desktop-form-control\)/);
    expect(bodyOf('.add-form .tag-editor')).toMatch(/padding:\s*2px 8px/);
    expect(bodyOf('.add-form .field > .row')).toMatch(/flex-wrap:\s*nowrap/);
    expect(bodyOf('.add-form .field > .row')).toMatch(/margin:\s*0/);
  });

  it('TC-03：不改 .input-time 宽度/弹性，也无 order 或 display: contents', () => {
    expect(block1024).not.toMatch(/\.input-time/);
    expect(desktopCss).not.toMatch(/\border\s*:/);
    expect(desktopCss).not.toMatch(/display:\s*contents/);
  });
});

describe('TaskFormFields DOM 契约（TC-04）', () => {
  const html = renderToStaticMarkup(
    createElement(TaskFormFields, {
      value: emptyTaskDraft(),
      onChange: () => {},
      autoFocusTitle: true,
      tagSuggestions: ['work'],
    }),
  );

  it('直系子节点顺序仍为 标题 → 标签 → 轻重 → 备注 → 链接 → 截止日 → 预估分钟', () => {
    const markers = [
      '<input class="input" aria-label="任务标题"',
      '<div class="field"><span>标签（最多 ',
      '<div class="row"><span class="muted">轻重</span>',
      '<label class="field"><span>备注</span>',
      '<label class="field"><span>链接</span>',
      '<label class="field"><span>截止日（可不填：那天才进清单，规划时优先排）</span>',
      '<label class="field"><span>预估分钟（可不填）</span>',
    ];
    const indexes = markers.map((marker) => html.indexOf(marker));
    for (const index of indexes) {
      expect(index).toBeGreaterThan(-1);
    }
    for (let i = 1; i < indexes.length; i += 1) {
      expect(indexes[i]).toBeGreaterThan(indexes[i - 1] ?? -1);
    }
  });

  it('8 个可访问名称与标签文案保持不变', () => {
    for (const label of [
      '任务标题',
      '添加标签',
      '轻重',
      '任务备注',
      '任务链接',
      '约期日期',
      '约期时间',
    ]) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    expect(html).toContain('预估分钟（可不填）');
  });

  it('共享组件与移动端不引入 tabindex 或桌面布局类', () => {
    const source = readFileSync(new URL('../src/components/TaskFormFields.tsx', import.meta.url), 'utf8');
    expect(source).not.toContain('tabindex');
    expect(source).not.toContain('tabIndex');
    expect(source).not.toContain('add-form');
  });
});
