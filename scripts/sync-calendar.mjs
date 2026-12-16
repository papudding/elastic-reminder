#!/usr/bin/env node
/**
 * 从 macOS「日历」拉取未来 N 天的日程，写进弹性清单的忙碌时段。
 * 只增不删：同一天里标题和时间都一样的不重复写。
 *
 * 用法：
 *   node scripts/sync-calendar.mjs --days 14 [--base http://127.0.0.1:8790] [--dry-run]
 * 默认连本机 8790；应用跑在别的机器上时用 --base 指过去。
 */
import { execFileSync } from 'node:child_process';

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) {
    return fallback;
  }
  const next = process.argv[index + 1];
  return next === undefined || next.startsWith('--') ? true : next;
}

const days = Number(arg('days', 14));
const base = String(arg('base', 'http://127.0.0.1:8790')).replace(/\/$/, '');
const dryRun = arg('dry-run', false) === true;
const withAllDay = arg('all-day', false) === true;
const clean = arg('clean', false) === true;
const PREFIX = '日程·';

const jxa = `
const Calendar = Application('Calendar');
const start = new Date(Date.now() - 60 * 60 * 1000);
const end = new Date(Date.now() + ${days} * 24 * 60 * 60 * 1000);
const out = [];
Calendar.calendars().forEach((cal) => {
  let events = [];
  try {
    events = cal.events.whose({
      _and: [
        { startDate: { _greaterThanEquals: start } },
        { startDate: { _lessThanEquals: end } },
      ],
    })();
  } catch (error) {
    events = [];
  }
  events.forEach((event) => {
    const summary = event.summary();
    const startDate = event.startDate();
    const endDate = event.endDate();
    if (!summary || !startDate || !endDate) {
      return;
    }
    out.push({
      title: summary,
      calendar: cal.name(),
      start: startDate.toISOString(),
      end: endDate.toISOString(),
      allDay: Boolean(event.alldayEvent()),
      location: event.location() || '',
    });
  });
});
JSON.stringify(out);
`;

function readCalendar() {
  const raw = execFileSync('osascript', ['-l', 'JavaScript', '-e', jxa], {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  }).trim();
  return JSON.parse(raw);
}

/** 按 +08:00 取日期和时间，跟服务端一致。 */
function part(iso, field) {
  const date = new Date(iso);
  const shifted = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, '0');
  if (field === 'date') {
    return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
  }
  return `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

async function getContext(date) {
  const response = await fetch(`${base}/api/day-context/${date}`);
  if (!response.ok) {
    throw new Error(`读 ${date} 上下文失败：HTTP ${response.status}`);
  }
  return response.json();
}

const events = readCalendar();
const byDate = new Map();
for (const event of events) {
  // 全天日程（打卡、纪念日那类）不占整天，否则排布会一整天没空；要的话加 --all-day。
  if (event.allDay && !withAllDay) {
    continue;
  }
  const date = part(event.start, 'date');
  const start = event.allDay ? '00:00' : part(event.start, 'start');
  const end = event.allDay ? '23:59' : part(event.end, 'end');
  if (end <= start) {
    continue;
  }
  const block = {
    start,
    end,
    label: `${PREFIX}${event.location ? `${event.title} · ${event.location}` : event.title}`,
  };
  byDate.set(date, [...(byDate.get(date) ?? []), block]);
}

let added = 0;
for (const [date, blocks] of [...byDate.entries()].sort()) {
  const context = await getContext(date);
  if (clean) {
    for (const block of context.busyBlocks ?? []) {
      if (!block.label.startsWith(PREFIX)) {
        continue;
      }
      await fetch(`${base}/api/day-context/${date}/busy-blocks/${block.id}`, { method: 'DELETE' });
    }
    context.busyBlocks = (context.busyBlocks ?? []).filter((block) => !block.label.startsWith(PREFIX));
  }
  const existing = new Set((context.busyBlocks ?? []).map((block) => `${block.start}-${block.end}-${block.label}`));
  const fresh = blocks.filter((block) => !existing.has(`${block.start}-${block.end}-${block.label}`));
  if (fresh.length === 0) {
    continue;
  }
  console.log(`${date} 新增 ${fresh.length} 条：${fresh.map((b) => `${b.start}-${b.end} ${b.label}`).join('，')}`);
  if (dryRun) {
    added += fresh.length;
    continue;
  }
  for (const block of fresh) {
    const response = await fetch(`${base}/api/day-context/${date}/busy-blocks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(block),
    });
    if (!response.ok) {
      throw new Error(`写 ${date} 失败：HTTP ${response.status} ${await response.text()}`);
    }
    added += 1;
  }
  if (!dryRun) {
    // 日程变了，今天这类已排的建议时段重排一遍（没开始、没手改的才动）。
    await fetch(`${base}/api/schedule/${date}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ replan: true }),
    });
  }
}

console.log(`${dryRun ? '预演' : '完成'}：${byDate.size} 天，${added} 条日程${dryRun ? '（未写入）' : '已写入'}`);
