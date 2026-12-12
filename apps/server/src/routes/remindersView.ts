import { Router } from 'express';
import { localDateOf } from '../reminders/reminderScheduler.js';
import { ackToken } from '../ack/token.js';
import type { ReminderStore } from '../reminders/reminderStore.js';
import type { ServerContainer } from '../container.js';
import type { AckRecord } from '../ack/store.js';

export interface RemindersViewDeps {
  container: ServerContainer;
  store: ReminderStore;
  secret: string;
  publicUrl: string | null;
  clock: { now(): Date };
}

function minutesBetween(from: Date, to: string): number {
  const [h, m] = to.split(':').map(Number);
  const at = new Date(from);
  at.setHours(h ?? 0, m ?? 0, 0, 0);
  return Math.round((at.getTime() - from.getTime()) / 60_000);
}

/** 给快捷指令/脚本用的只读清单：今天还要做什么、几分钟后到、确认链接。 */
export function remindersViewRouter(deps: RemindersViewDeps): Router {
  const router = Router();

  router.get('/today', async (_req, res) => {
    const now = deps.clock.now();
    const date = localDateOf(now);
    const items = await deps.container.services.today.getToday(date);
    const acks: AckRecord[] = deps.container.acks.listByDate(date);

    const rows = [];
    for (const item of items) {
      const { entry, task } = item;
      const time = entry.recommendedSlot?.start ?? task.fixedTime ?? null;
      const ack: AckRecord | null = acks.find((record) => record.entryId === entry.id) ?? null;
      const status =
        entry.completedAt !== null
          ? 'done'
          : entry.skippedAt !== null
            ? 'skipped'
            : ack?.status === 'confirmed'
              ? 'started'
              : ack?.status === 'abandoned'
                ? 'abandoned'
                : time === null
                  ? 'unscheduled'
                  : minutesBetween(now, time) > 0
                    ? 'upcoming'
                    : minutesBetween(now, time) >= -60
                      ? 'due'
                      : 'overdue';
      rows.push({
        entryId: entry.id,
        taskId: task.id,
        title: task.title,
        note: task.note,
        url: task.url ?? null,
        time,
        minutesUntil: time === null ? null : minutesBetween(now, time),
        source: entry.source,
        status,
        ack: ack === null ? null : { status: ack.status, attempts: ack.attempts },
        confirmUrl:
          ack !== null && ack.status === 'pending' && deps.publicUrl !== null
            ? `${deps.publicUrl.replace(/\/$/, '')}/ack/${date}/${entry.id}?t=${ackToken(deps.secret, date, entry.id)}`
            : null,
      });
    }

    rows.sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'));
    res.json({ date, now: now.toISOString(), count: rows.length, items: rows });
  });

  return router;
}
