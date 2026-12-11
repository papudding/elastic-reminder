import { execFile as nodeExecFile } from 'node:child_process';
import { promisify } from 'node:util';

export interface ReminderItem {
  title: string;
  /** 建议时段，格式 HH:mm–HH:mm；没有就只推标题。 */
  slot: string | null;
}

export type ExecFile = (
  command: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string }>;

export interface AppleScriptReminderOptions {
  enabled: boolean;
  platform?: NodeJS.Platform;
  execFile?: ExecFile;
}

const defaultExecFile: ExecFile = promisify(nodeExecFile) as unknown as ExecFile;

export function escapeAppleScript(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** FR-100：单向轻量联动，只往提醒事项里加，不读也不改已有提醒。 */
export function buildReminderScript(items: readonly ReminderItem[]): string {
  const lines = items.map((item) => {
    const name = item.slot === null ? item.title : `${item.title}（建议 ${item.slot}）`;
    return `make new reminder at end of default list with properties {name:"${escapeAppleScript(name)}"}`;
  });
  return ['tell application "Reminders"', ...lines, 'end tell'].join('\n');
}

export class AppleScriptReminderService {
  private readonly enabled: boolean;
  private readonly platform: NodeJS.Platform;
  private readonly execFile: ExecFile;

  constructor(options: AppleScriptReminderOptions) {
    this.enabled = options.enabled;
    this.platform = options.platform ?? process.platform;
    this.execFile = options.execFile ?? defaultExecFile;
  }

  /** 返回真正推出去的条数；未启用、非 macOS 或失败都是 0，不影响抽取本身。 */
  async push(items: readonly ReminderItem[]): Promise<number> {
    if (!this.enabled || this.platform !== 'darwin' || items.length === 0) {
      return 0;
    }
    try {
      await this.execFile('osascript', ['-e', buildReminderScript(items)]);
      return items.length;
    } catch {
      // 未授权自动化或提醒事项不可用时静默跳过，抽取结果不受影响。
      return 0;
    }
  }
}
