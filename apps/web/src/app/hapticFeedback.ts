export const HAPTIC_VIBRATE_MS = 20;
export const HAPTIC_DEDUPE_MS = 100;
export const HAPTIC_PULSE_MS = 200;
export const HAPTIC_PULSE_CLASS = 'btn-haptic-pulse';

export type HapticAction = 'complete' | 'progress-down' | 'progress-up' | 'check-in' | 'confirm-start';

export const HAPTIC_ACTIONS: readonly HapticAction[] = [
  'complete',
  'progress-down',
  'progress-up',
  'check-in',
  'confirm-start',
];

export type HapticAttemptResult = boolean | undefined | void;

export type HapticResult = 'vibrate' | 'ios' | 'pulse' | 'deduped' | 'ignored';

export interface HapticTarget {
  readonly disabled: boolean;
  pulse(active: boolean): void;
}

export interface HapticRuntime {
  /** undefined 表示当前环境没有可调用的 navigator.vibrate。 */
  vibrate?: (durationMs: number) => HapticAttemptResult;
  /** undefined 表示未命中 R-09 验证白名单，禁止尝试 iPhone 方案。 */
  iphone?: () => HapticAttemptResult;
}

export interface HapticClock {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(handle: number): void;
}

export interface HapticFeedbackDeps {
  clock: HapticClock;
  getRuntime: () => HapticRuntime;
}

export interface HapticFeedback {
  trigger(action: HapticAction, target: HapticTarget | null): HapticResult;
  dispose(): void;
}

export interface IosFingerprintInput {
  userAgent: string;
  screenWidth: number;
  screenHeight: number;
  devicePixelRatio: number;
  standalone: boolean;
}

export interface IosDeviceFingerprint {
  osVersion: string;
  screenShortSide: number;
  screenLongSide: number;
  devicePixelRatio: number;
  openingMode: 'browser' | 'standalone';
}

export interface VerifiedIosProfile extends IosDeviceFingerprint {
  model: string;
}

/** 初始为空；只有真机验证通过后才允许追加条目。 */
export const VERIFIED_IOS_PROFILES: readonly VerifiedIosProfile[] = [];

const IPHONE_OS_PATTERN = /iPhone OS (\d+)(?:_(\d+))?(?:_(\d+))?/;

export function readIosFingerprint(input: IosFingerprintInput): IosDeviceFingerprint | null {
  const match = IPHONE_OS_PATTERN.exec(input.userAgent);
  if (match === null) {
    return null;
  }
  const osVersion = [match[1], match[2], match[3]].filter((part): part is string => part !== undefined).join('.');
  return {
    osVersion,
    screenShortSide: Math.min(input.screenWidth, input.screenHeight),
    screenLongSide: Math.max(input.screenWidth, input.screenHeight),
    devicePixelRatio: Math.round(input.devicePixelRatio * 100) / 100,
    openingMode: input.standalone ? 'standalone' : 'browser',
  };
}

export function findVerifiedIosProfile(
  fingerprint: IosDeviceFingerprint,
  profiles: readonly VerifiedIosProfile[] = VERIFIED_IOS_PROFILES,
): VerifiedIosProfile | null {
  for (const profile of profiles) {
    if (
      profile.osVersion === fingerprint.osVersion &&
      profile.screenShortSide === fingerprint.screenShortSide &&
      profile.screenLongSide === fingerprint.screenLongSide &&
      profile.devicePixelRatio === fingerprint.devicePixelRatio &&
      profile.openingMode === fingerprint.openingMode
    ) {
      return profile;
    }
  }
  return null;
}

function isHapticAction(action: HapticAction): boolean {
  return HAPTIC_ACTIONS.includes(action);
}

export function createHapticFeedback({ clock, getRuntime }: HapticFeedbackDeps): HapticFeedback {
  let lastTriggeredAt: number | null = null;
  const activePulses = new Map<HapticTarget, number>();

  function safeClearTimeout(handle: number): void {
    try {
      clock.clearTimeout(handle);
    } catch {
      // 计时器清理失败不阻断点击流程。
    }
  }

  function readDisabled(target: HapticTarget): boolean {
    try {
      return target.disabled === true;
    } catch {
      return true;
    }
  }

  function trigger(action: HapticAction, target: HapticTarget | null): HapticResult {
    if (!isHapticAction(action)) {
      return 'ignored';
    }
    if (target === null || readDisabled(target)) {
      return 'ignored';
    }

    let now = 0;
    try {
      now = clock.now();
    } catch {
      now = 0;
    }
    if (lastTriggeredAt !== null && now - lastTriggeredAt < HAPTIC_DEDUPE_MS) {
      return 'deduped';
    }

    let runtime: HapticRuntime = {};
    try {
      runtime = getRuntime() ?? {};
    } catch {
      runtime = {};
    }

    if (typeof runtime.vibrate === 'function') {
      try {
        if (runtime.vibrate(HAPTIC_VIBRATE_MS) !== false) {
          lastTriggeredAt = now;
          return 'vibrate';
        }
      } catch {
        // 震动调用失败后继续尝试 iPhone 通道或降级。
      }
    }

    if (typeof runtime.iphone === 'function') {
      try {
        if (runtime.iphone() !== false) {
          lastTriggeredAt = now;
          return 'ios';
        }
      } catch {
        // iPhone 方案失败后降级为视觉脉冲。
      }
    }

    lastTriggeredAt = now;
    try {
      target.pulse(true);
    } catch {
      // 脉冲样式加不上也继续走清理与返回，最坏情况是无脉冲。
    }

    const previous = activePulses.get(target);
    if (previous !== undefined) {
      safeClearTimeout(previous);
      activePulses.delete(target);
    }

    let scheduled: number | null = null;
    try {
      scheduled = clock.setTimeout(() => {
        if (activePulses.get(target) !== scheduled) {
          return;
        }
        activePulses.delete(target);
        try {
          target.pulse(false);
        } catch {
          // 移除样式失败不抛出。
        }
      }, HAPTIC_PULSE_MS);
      activePulses.set(target, scheduled);
    } catch {
      try {
        target.pulse(false);
      } catch {
        // 清理失败也不抛出。
      }
    }
    return 'pulse';
  }

  function dispose(): void {
    for (const [target, handle] of activePulses) {
      safeClearTimeout(handle);
      try {
        target.pulse(false);
      } catch {
        // 清理失败也不抛出。
      }
    }
    activePulses.clear();
    lastTriggeredAt = null;
  }

  return { trigger, dispose };
}
