import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DayTimeline } from '../src/components/DayTimeline';

const baseProps = { entries: [], busy: [], onSelect: () => {} };

describe('DayTimeline 聚焦视口', () => {
  it('聚焦高度交给 CSS 变量，桌面断点才能覆盖默认上限', () => {
    const html = renderToStaticMarkup(createElement(DayTimeline, { ...baseProps, now: '22:15' }));

    expect(html).toContain('class="timeline-wrap timeline-focus"');
    expect(html).toContain('style="--timeline-focus-height:336px"');
    expect(html).not.toContain('max-height');
  });

  it('不传 now 时不进入聚焦滚动视口', () => {
    const html = renderToStaticMarkup(createElement(DayTimeline, baseProps));

    expect(html).toContain('class="timeline-wrap"');
    expect(html).not.toContain('timeline-focus');
    expect(html).not.toContain('--timeline-focus-height');
  });
});
