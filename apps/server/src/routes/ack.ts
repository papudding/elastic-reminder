import { Router } from 'express';
import type { ServerContainer } from '../container.js';
import { HttpError } from '../http.js';
import type { AckRecord, AckStore } from '../ack/store.js';
import { verifyAckToken } from '../ack/token.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function assertDate(value: unknown): string {
  const date = String(value ?? '');
  if (!DATE_PATTERN.test(date)) {
    throw new HttpError(400, 'date 必须是 YYYY-MM-DD');
  }
  return date;
}

/** 页面里用的接口：读当天确认状态、在页面上点「确认开始」。 */
export function ackRouter(container: ServerContainer): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const date = assertDate(req.query.date);
    res.json(container.acks.listByDate(date));
  });

  router.post('/confirm', (req, res) => {
    const body = (req.body ?? {}) as { date?: unknown; entryId?: unknown };
    assertDate(body.date);
    const entryId = String(body.entryId ?? '');
    if (entryId.length === 0) {
      throw new HttpError(400, '缺 entryId');
    }
    const record = container.acks.get(entryId);
    if (record === null) {
      throw new HttpError(404, '没有这条提醒');
    }
    if (record.status === 'pending') {
      container.acks.confirm(entryId, new Date().toISOString());
    }
    res.json(container.acks.get(entryId));
  });

  return router;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function hhmmOfIso(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export interface AckPageLink {
  href: string;
  label: string;
}

export function renderAckPage(title: string, lines: string[], toApp?: AckPageLink): string {
  const body = lines.map((line) => `<p class="line">${escapeHtml(line)}</p>`).join('');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="theme-color" content="#f7f2e8" />
<title>${escapeHtml(title)} · 弹性任务清单</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100dvh; display: grid; place-items: center;
    background: #e9e1d2; color: #211d17; padding: 24px;
    font-family: -apple-system, "PingFang SC", "Hiragino Sans GB", sans-serif;
  }
  main {
    width: min(100%, 420px); background: #f7f2e8; border: 1px solid #ddd2bf;
    border-radius: 14px; padding: 28px 24px;
    box-shadow: 0 1px 0 rgba(33,29,23,.04), 0 18px 40px -28px rgba(33,29,23,.45);
  }
  h1 {
    margin: 0 0 14px; font-family: "Songti SC", "Noto Serif SC", "Source Han Serif SC", serif;
    font-size: 24px; font-weight: 600; letter-spacing: .02em;
  }
  .line { margin: 6px 0; font-size: 14.5px; line-height: 1.7; color: #5a5248; }
  .hint { margin-top: 20px; font-size: 12.5px; color: #8b8272; }
  .to-app { margin: 22px 0 0; }
  .to-app a {
    display: inline-block; padding: 10px 18px; border-radius: 8px;
    background: #211d17; color: #f7f2e8; text-decoration: none; font-size: 14px;
  }
</style>
</head>
<body>
<main>
  <h1>${escapeHtml(title)}</h1>
  ${body}
  ${toApp === undefined ? '' : `<p class="to-app"><a href="${escapeHtml(toApp.href)}">${escapeHtml(toApp.label)}</a></p>`}
  <p class="hint">弹性任务清单 · 可以关掉这一页</p>
</main>
</body>
</html>`;
}

export interface AckPageDeps {
  store: AckStore;
  secret: string;
  clock?: { now(): Date };
  /** 站点的对外地址，用来给「去今日清单」拼深链。 */
  publicUrl?: string | null;
}

function appLink(deps: AckPageDeps, entryId: string): AckPageLink | undefined {
  if (deps.publicUrl === null || deps.publicUrl === undefined || deps.publicUrl === '') {
    return undefined;
  }
  const base = deps.publicUrl.replace(/\/$/, '');
  return { href: `${base}/?focus=${encodeURIComponent(entryId)}`, label: '去今日清单看这条' };
}

/** 提醒通知点进来的入口：验证签名后直接确认「已开始」，顺手回一页结果。 */
export function createAckPageHandler(deps: AckPageDeps) {
  return (date: string, entryId: string, token: string): { status: number; html: string } => {
    if (!DATE_PATTERN.test(date) || !verifyAckToken(deps.secret, date, entryId, token)) {
      return {
        status: 400,
        html: renderAckPage('链接无效', ['这个确认链接的签名对不上，可能是复制时截断了。']),
      };
    }
    const record = deps.store.get(entryId);
    if (record === null) {
      return {
        status: 404,
        html: renderAckPage('没有这条提醒', ['可能是这一条已经被清掉了。打开清单看看今天的安排。']),
      };
    }
    if (record.status === 'confirmed') {
      return {
        status: 200,
        html: renderAckPage('已经确认过了', [
          `确认时间是 ${hhmmOfIso(record.confirmedAt ?? '')}，去把这件事做完就行。`,
        ], appLink(deps, entryId)),
      };
    }
    if (record.status === 'abandoned') {
      return {
        status: 200,
        html: renderAckPage('这轮已经算没开始了', [
          '提醒发了 5 次都没确认，这条今天按「没开展」记下了，不会再响。',
        ]),
      };
    }
    const now = deps.clock?.now() ?? new Date();
    const updated = deps.store.confirm(entryId, now.toISOString());
    return {
      status: 200,
      html: renderAckPage('已确认开始', [
        `${hhmmOfIso(now.toISOString())} 记下了，这条不会再提醒。`,
        `这是第 ${(updated?.attempts ?? record.attempts) + 1} 次提醒，去把这件事做完就行。`,
      ], appLink(deps, entryId)),
    };
  };
}

/** 返回 AckRecord 的 HTML 页面里用的一句话状态，供清单页展示。 */
export function ackSummary(record: AckRecord): string {
  if (record.status === 'confirmed') {
    return `已开始 ${hhmmOfIso(record.confirmedAt ?? '')}`;
  }
  if (record.status === 'abandoned') {
    return '本次没开始';
  }
  return record.attempts === 0 ? '还没到点' : `已提醒 ${record.attempts}/5`;
}
