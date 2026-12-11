import type { TodayEntry } from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';
import type { ReminderItem } from './appleScriptReminders.js';

/** FR-100：只有抽成今日项（source = draw）的条目才推提醒，手动放进今日的不推。 */
export async function pushReminders(
  container: ServerContainer,
  entries: readonly TodayEntry[],
): Promise<number> {
  const drawn = entries.filter((entry) => entry.source === 'draw');
  if (drawn.length === 0) {
    return 0;
  }
  const items: ReminderItem[] = [];
  for (const entry of drawn) {
    const task = await container.services.taskPool.getTask(entry.taskId).catch(() => null);
    if (task === null) {
      continue;
    }
    items.push({
      title: task.title,
      slot:
        entry.recommendedSlot === null
          ? null
          : `${entry.recommendedSlot.start}–${entry.recommendedSlot.end}`,
    });
  }
  return container.reminders.push(items);
}
