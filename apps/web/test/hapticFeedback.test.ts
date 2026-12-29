import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createHapticFeedback,
  findVerifiedIosProfile,
  HAPTIC_ACTIONS,
  HAPTIC_DEDUPE_MS,
  HAPTIC_PULSE_MS,
  HAPTIC_VIBRATE_MS,
  readIosFingerprint,
  VERIFIED_IOS_PROFILES,
  type HapticAction,
  type HapticClock,
  type HapticRuntime,
  type HapticTarget,
  type IosDeviceFingerprint,
  type VerifiedIosProfile,
} from '../src/app/hapticFeedback';

class FakeClock implements HapticClock {
  private current = 0;
  private nextHandle = 1;
  private timers = new Map<number, { dueAt: number; callback: () => void }>();

  now(): number {
    return this.current;
  }

  setTimeout(callback: () => void, delayMs: number): number {
    const handle = this.nextHandle;
    this.nextHandle += 1;
    this.timers.set(handle, { dueAt: this.current + delayMs, callback });
    return handle;
  }

  clearTimeout(handle: number): void {
    this.timers.delete(handle);
  }

  setTime(ms: number): void {
    this.current = ms;
  }

  advance(ms: number): void {
    const target = this.current + ms;
    while (true) {
      let next: { handle: number; dueAt: number; callback: () => void } | null = null;
      for (const [handle, timer] of this.timers) {
        if (timer.dueAt <= target && (next === null || timer.dueAt < next.dueAt)) {
          next = { handle, dueAt: timer.dueAt, callback: timer.callback };
        }
      }
      if (next === null) {
        break;
      }
      this.timers.delete(next.handle);
      this.current = next.dueAt;
      next.callback();
    }
    this.current = target;
  }

  pendingCount(): number {
    return this.timers.size;
  }
}

class FakeTarget implements HapticTarget {
  disabled = false;
  pulses: boolean[] = [];
  pulseError: Error | null = null;

  pulse(active: boolean): void {
    this.pulses.push(active);
    if (this.pulseError !== null) {
      throw this.pulseError;
    }
  }
}

function vibrateRuntime(calls: number[], result: boolean | undefined, iphone?: () => boolean): HapticRuntime {
  const runtime: HapticRuntime = {
    vibrate: (durationMs) => {
      calls.push(durationMs);
      return result;
    },
  };
  if (iphone !== undefined) {
    runtime.iphone = iphone;
  }
  return runtime;
}

describe('触感反馈控制器', () => {
  it('TC-01 五个白名单动作都调用 vibrate(20)，不触发 iPhone 或脉冲', () => {
    for (const resultValue of [true, undefined]) {
      const clock = new FakeClock();
      const vibrateCalls: number[] = [];
      let iphoneCalls = 0;
      const target = new FakeTarget();
      const controller = createHapticFeedback({
        clock,
        getRuntime: () =>
          vibrateRuntime(vibrateCalls, resultValue, () => {
            iphoneCalls += 1;
            return true;
          }),
      });

      for (const [index, action] of HAPTIC_ACTIONS.entries()) {
        clock.setTime(index * HAPTIC_DEDUPE_MS);
        expect(controller.trigger(action, target)).toBe('vibrate');
      }

      expect(vibrateCalls).toEqual([HAPTIC_VIBRATE_MS, HAPTIC_VIBRATE_MS, HAPTIC_VIBRATE_MS, HAPTIC_VIBRATE_MS, HAPTIC_VIBRATE_MS]);
      expect(HAPTIC_VIBRATE_MS).toBe(20);
      expect(iphoneCalls).toBe(0);
      expect(target.pulses).toEqual([]);
    }
  });

  it('TC-06 进度边界（0/100）不影响触感触发', () => {
    const clock = new FakeClock();
    const vibrateCalls: number[] = [];
    const target = new FakeTarget();
    const controller = createHapticFeedback({
      clock,
      getRuntime: () => vibrateRuntime(vibrateCalls, true),
    });

    clock.setTime(0);
    expect(controller.trigger('progress-down', target)).toBe('vibrate');
    clock.setTime(100);
    expect(controller.trigger('progress-up', target)).toBe('vibrate');
    expect(vibrateCalls).toHaveLength(2);
  });

  it('TC-07 100 毫秒去重：99 毫秒重复被去重，100 毫秒再次有效', () => {
    const clock = new FakeClock();
    const vibrateCalls: number[] = [];
    const target = new FakeTarget();
    const controller = createHapticFeedback({
      clock,
      getRuntime: () => vibrateRuntime(vibrateCalls, true),
    });

    clock.setTime(0);
    expect(controller.trigger('progress-up', target)).toBe('vibrate');
    clock.setTime(99);
    expect(controller.trigger('progress-up', target)).toBe('deduped');
    expect(vibrateCalls).toHaveLength(1);
    clock.setTime(100);
    expect(controller.trigger('progress-up', target)).toBe('vibrate');
    expect(vibrateCalls).toHaveLength(2);
  });

  it('TC-09 脉冲生命周期：被去重不延长原计时器，100 毫秒后重触发重新计 200 毫秒', () => {
    const clock = new FakeClock();
    const target = new FakeTarget();
    const controller = createHapticFeedback({ clock, getRuntime: () => ({}) });

    clock.setTime(0);
    expect(controller.trigger('progress-up', target)).toBe('pulse');
    expect(target.pulses).toEqual([true]);
    clock.setTime(50);
    expect(controller.trigger('check-in', target)).toBe('deduped');
    expect(target.pulses).toEqual([true]);
    clock.advance(149);
    expect(target.pulses).toEqual([true]);
    clock.advance(1);
    expect(target.pulses).toEqual([true, false]);

    const clock2 = new FakeClock();
    const target2 = new FakeTarget();
    const controller2 = createHapticFeedback({ clock: clock2, getRuntime: () => ({}) });
    clock2.setTime(0);
    expect(controller2.trigger('progress-up', target2)).toBe('pulse');
    clock2.setTime(100);
    expect(controller2.trigger('progress-up', target2)).toBe('pulse');
    expect(target2.pulses).toEqual([true, true]);
    clock2.advance(99);
    expect(target2.pulses).toEqual([true, true]);
    clock2.advance(1);
    expect(target2.pulses).toEqual([true, true]);
    clock2.advance(99);
    expect(target2.pulses).toEqual([true, true]);
    clock2.advance(1);
    expect(target2.pulses).toEqual([true, true, false]);
    expect(HAPTIC_PULSE_MS).toBe(200);
  });

  it('TC-10 去重窗口跨按钮共享', () => {
    const clock = new FakeClock();
    const vibrateCalls: number[] = [];
    const controller = createHapticFeedback({
      clock,
      getRuntime: () => vibrateRuntime(vibrateCalls, true),
    });
    const targetA = new FakeTarget();
    const targetB = new FakeTarget();

    clock.setTime(0);
    expect(controller.trigger('progress-up', targetA)).toBe('vibrate');
    clock.setTime(50);
    expect(controller.trigger('check-in', targetB)).toBe('deduped');
    expect(targetB.pulses).toEqual([]);
    clock.setTime(100);
    expect(controller.trigger('check-in', targetB)).toBe('vibrate');
    expect(vibrateCalls).toHaveLength(2);
  });

  it('TC-11 白名单外动作与空目标返回 ignored 且不读取运行时', () => {
    const clock = new FakeClock();
    let runtimeCalls = 0;
    const target = new FakeTarget();
    const controller = createHapticFeedback({
      clock,
      getRuntime: () => {
        runtimeCalls += 1;
        return vibrateRuntime([], true);
      },
    });

    expect(controller.trigger('unknown' as HapticAction, target)).toBe('ignored');
    expect(controller.trigger('complete', null)).toBe('ignored');
    expect(runtimeCalls).toBe(0);
    expect(target.pulses).toEqual([]);
  });

  it('TC-12 禁用目标返回 ignored，可用目标正常触发', () => {
    const clock = new FakeClock();
    const vibrateCalls: number[] = [];
    const controller = createHapticFeedback({
      clock,
      getRuntime: () => vibrateRuntime(vibrateCalls, true),
    });
    const disabled = new FakeTarget();
    disabled.disabled = true;
    const enabled = new FakeTarget();

    expect(controller.trigger('complete', disabled)).toBe('ignored');
    expect(vibrateCalls).toHaveLength(0);
    expect(disabled.pulses).toEqual([]);
    expect(controller.trigger('complete', enabled)).toBe('vibrate');
    expect(vibrateCalls).toHaveLength(1);
  });

  it('TC-16 ignored 不占用去重窗口', () => {
    const clock = new FakeClock();
    const vibrateCalls: number[] = [];
    const controller = createHapticFeedback({
      clock,
      getRuntime: () => vibrateRuntime(vibrateCalls, true),
    });
    const disabled = new FakeTarget();
    disabled.disabled = true;
    const enabled = new FakeTarget();

    clock.setTime(0);
    expect(controller.trigger('unknown' as HapticAction, enabled)).toBe('ignored');
    clock.setTime(50);
    expect(controller.trigger('complete', disabled)).toBe('ignored');
    expect(controller.trigger('complete', enabled)).toBe('vibrate');
    expect(vibrateCalls).toHaveLength(1);
  });

  it('TC-18 无震动与 iPhone 能力时降级为脉冲并计为有效触发', () => {
    const clock = new FakeClock();
    const target = new FakeTarget();
    const controller = createHapticFeedback({ clock, getRuntime: () => ({}) });

    clock.setTime(0);
    expect(controller.trigger('progress-up', target)).toBe('pulse');
    expect(target.pulses).toEqual([true]);
    clock.setTime(99);
    expect(controller.trigger('check-in', target)).toBe('deduped');
  });

  it('TC-19 vibrate 返回 false 视为失败并降级为脉冲', () => {
    const clock = new FakeClock();
    const vibrateCalls: number[] = [];
    const target = new FakeTarget();
    const controller = createHapticFeedback({
      clock,
      getRuntime: () => vibrateRuntime(vibrateCalls, false),
    });

    expect(controller.trigger('check-in', target)).toBe('pulse');
    expect(vibrateCalls).toEqual([HAPTIC_VIBRATE_MS]);
    expect(target.pulses).toEqual([true]);
  });

  it('TC-22 能力读取与调用抛错均在内部捕获并继续执行', () => {
    const target1 = new FakeTarget();
    const runtimeThrows = createHapticFeedback({
      clock: new FakeClock(),
      getRuntime: () => {
        throw new Error('runtime failed');
      },
    });
    expect(runtimeThrows.trigger('progress-up', target1)).toBe('pulse');
    expect(target1.pulses).toEqual([true]);

    const target2 = new FakeTarget();
    const vibrateThrows = createHapticFeedback({
      clock: new FakeClock(),
      getRuntime: () => ({
        vibrate: () => {
          throw new Error('vibrate failed');
        },
      }),
    });
    expect(vibrateThrows.trigger('complete', target2)).toBe('pulse');
    expect(target2.pulses).toEqual([true]);

    const target3 = new FakeTarget();
    let iphoneCalls = 0;
    const vibrateThrowsIphoneOk = createHapticFeedback({
      clock: new FakeClock(),
      getRuntime: () => ({
        vibrate: () => {
          throw new Error('vibrate failed');
        },
        iphone: () => {
          iphoneCalls += 1;
          return true;
        },
      }),
    });
    expect(vibrateThrowsIphoneOk.trigger('complete', target3)).toBe('ios');
    expect(iphoneCalls).toBe(1);
    expect(target3.pulses).toEqual([]);

    const target4 = new FakeTarget();
    const iphoneThrows = createHapticFeedback({
      clock: new FakeClock(),
      getRuntime: () => ({
        iphone: () => {
          throw new Error('iphone failed');
        },
      }),
    });
    expect(iphoneThrows.trigger('check-in', target4)).toBe('pulse');
    expect(target4.pulses).toEqual([true]);

    let marker = false;
    marker = true;
    expect(marker).toBe(true);
  });

  it('TC-23 脉冲样式与计时器抛错时仍返回 pulse 且不向外抛出', () => {
    const clock = new FakeClock();
    const target = new FakeTarget();
    target.pulseError = new Error('pulse failed');
    const controller = createHapticFeedback({ clock, getRuntime: () => ({}) });

    expect(controller.trigger('progress-up', target)).toBe('pulse');
    expect(target.pulses).toEqual([true]);
    clock.advance(HAPTIC_PULSE_MS);
    expect(target.pulses).toEqual([true, false]);

    const throwingClock: HapticClock = {
      now: () => 0,
      setTimeout: () => {
        throw new Error('timer failed');
      },
      clearTimeout: () => {},
    };
    const target2 = new FakeTarget();
    const timerController = createHapticFeedback({ clock: throwingClock, getRuntime: () => ({}) });
    expect(timerController.trigger('complete', target2)).toBe('pulse');
    expect(target2.pulses).toEqual([true, false]);
  });

  it('TC-24 视觉脉冲 CSS 为静态样式且不含动画、过渡、位移或尺寸属性', () => {
    const css = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8');
    const start = css.indexOf('.btn.btn-haptic-pulse {');
    expect(start).toBeGreaterThanOrEqual(0);
    const end = css.indexOf('}', start);
    const block = css.slice(start, end);

    expect(block).toMatch(/box-shadow|outline|background-color|opacity/);
    expect(block).not.toMatch(/\b(animation|transition|transform|scale)\b/);
    expect(block).not.toMatch(/\b(width|height|margin|padding|position|font|top|left|right|bottom)\b/);
    expect(HAPTIC_PULSE_MS).toBe(200);
    expect(HAPTIC_DEDUPE_MS).toBe(100);
  });

  it('TC-26 iPhone 指纹解析与白名单全字段精确匹配', () => {
    const ua18_7 =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1';
    const ua18_7_1 =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7.1 Mobile/15E148 Safari/604.1';
    const desktopUa =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';

    const fingerprint = readIosFingerprint({
      userAgent: ua18_7,
      screenWidth: 844,
      screenHeight: 390,
      devicePixelRatio: 2.999,
      standalone: false,
    });
    expect(fingerprint).toEqual({
      osVersion: '18.7',
      screenShortSide: 390,
      screenLongSide: 844,
      devicePixelRatio: 3,
      openingMode: 'browser',
    });
    if (fingerprint === null) {
      throw new Error('expected iPhone fingerprint');
    }

    expect(
      readIosFingerprint({
        userAgent: ua18_7_1,
        screenWidth: 390,
        screenHeight: 844,
        devicePixelRatio: 3,
        standalone: true,
      }),
    ).toEqual({
      osVersion: '18.7.1',
      screenShortSide: 390,
      screenLongSide: 844,
      devicePixelRatio: 3,
      openingMode: 'standalone',
    });
    expect(
      readIosFingerprint({
        userAgent: desktopUa,
        screenWidth: 1440,
        screenHeight: 900,
        devicePixelRatio: 1,
        standalone: false,
      }),
    ).toBeNull();

    const profile: VerifiedIosProfile = { ...fingerprint, model: 'iPhone 16' };
    expect(findVerifiedIosProfile(fingerprint, [profile])).toEqual(profile);

    const mismatches: IosDeviceFingerprint[] = [
      { ...fingerprint, osVersion: '18.7.1' },
      { ...fingerprint, screenShortSide: 393 },
      { ...fingerprint, screenLongSide: 852 },
      { ...fingerprint, devicePixelRatio: 2 },
      { ...fingerprint, openingMode: 'standalone' },
    ];
    for (const mismatch of mismatches) {
      expect(findVerifiedIosProfile(mismatch, [profile])).toBeNull();
    }
    expect(VERIFIED_IOS_PROFILES).toEqual([]);
    expect(findVerifiedIosProfile(fingerprint)).toBeNull();
  });

  it('TC-27 命中白名单时 iPhone 通道成功返回 ios 且不触发脉冲', () => {
    for (const resultValue of [true, undefined]) {
      const clock = new FakeClock();
      let iphoneCalls = 0;
      const target = new FakeTarget();
      const controller = createHapticFeedback({
        clock,
        getRuntime: () => ({
          iphone: () => {
            iphoneCalls += 1;
            return resultValue;
          },
        }),
      });

      clock.setTime(0);
      expect(controller.trigger('complete', target)).toBe('ios');
      expect(iphoneCalls).toBe(1);
      expect(target.pulses).toEqual([]);
      clock.setTime(99);
      expect(controller.trigger('complete', target)).toBe('deduped');
      clock.setTime(100);
      expect(controller.trigger('complete', target)).toBe('ios');
      expect(iphoneCalls).toBe(2);
    }
  });

  it('TC-28 iPhone 通道返回 false 或抛错时降级为脉冲', () => {
    const targetFalse = new FakeTarget();
    const falseController = createHapticFeedback({
      clock: new FakeClock(),
      getRuntime: () => ({ iphone: () => false }),
    });
    expect(falseController.trigger('check-in', targetFalse)).toBe('pulse');
    expect(targetFalse.pulses).toEqual([true]);

    const targetThrow = new FakeTarget();
    const throwController = createHapticFeedback({
      clock: new FakeClock(),
      getRuntime: () => ({
        iphone: () => {
          throw new Error('iphone failed');
        },
      }),
    });
    expect(throwController.trigger('check-in', targetThrow)).toBe('pulse');
    expect(targetThrow.pulses).toEqual([true]);
  });

  it('TC-29 判定顺序：vibrate 成功短路，失败后转移 iPhone 通道', () => {
    const clock = new FakeClock();
    let vibrateCalls = 0;
    let iphoneCalls = 0;
    const bothOk = createHapticFeedback({
      clock,
      getRuntime: () => ({
        vibrate: () => {
          vibrateCalls += 1;
          return true;
        },
        iphone: () => {
          iphoneCalls += 1;
          return true;
        },
      }),
    });
    expect(bothOk.trigger('progress-up', new FakeTarget())).toBe('vibrate');
    expect(vibrateCalls).toBe(1);
    expect(iphoneCalls).toBe(0);

    const clock2 = new FakeClock();
    let iphoneCalls2 = 0;
    const vibrateFalse = createHapticFeedback({
      clock: clock2,
      getRuntime: () => ({
        vibrate: () => false,
        iphone: () => {
          iphoneCalls2 += 1;
          return true;
        },
      }),
    });
    expect(vibrateFalse.trigger('progress-up', new FakeTarget())).toBe('ios');
    expect(iphoneCalls2).toBe(1);

    const clock3 = new FakeClock();
    let iphoneCalls3 = 0;
    const vibrateAbsent = createHapticFeedback({
      clock: clock3,
      getRuntime: () => ({
        iphone: () => {
          iphoneCalls3 += 1;
          return true;
        },
      }),
    });
    expect(vibrateAbsent.trigger('progress-up', new FakeTarget())).toBe('ios');
    expect(iphoneCalls3).toBe(1);
  });

  it('TC-30 非 iPhone、空白名单与不匹配指纹均不进入 iPhone 通道', () => {
    expect(
      readIosFingerprint({
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/155.0.0.0 Safari/537.36',
        screenWidth: 390,
        screenHeight: 844,
        devicePixelRatio: 3,
        standalone: false,
      }),
    ).toBeNull();

    const fingerprint: IosDeviceFingerprint = {
      osVersion: '18.7',
      screenShortSide: 390,
      screenLongSide: 844,
      devicePixelRatio: 3,
      openingMode: 'browser',
    };
    expect(findVerifiedIosProfile(fingerprint, [])).toBeNull();
    expect(findVerifiedIosProfile(fingerprint, [{ ...fingerprint, osVersion: '18.6', model: 'iPhone 16' }])).toBeNull();

    const target = new FakeTarget();
    const controller = createHapticFeedback({ clock: new FakeClock(), getRuntime: () => ({}) });
    expect(controller.trigger('progress-up', target)).toBe('pulse');
    expect(target.pulses).toEqual([true]);
  });

  it('TC-36 dispose 清理计时器、样式与去重状态，且幂等可继续使用', () => {
    const clock = new FakeClock();
    const target = new FakeTarget();
    const controller = createHapticFeedback({ clock, getRuntime: () => ({}) });

    clock.setTime(0);
    expect(controller.trigger('progress-up', target)).toBe('pulse');
    expect(target.pulses).toEqual([true]);

    clock.setTime(20);
    controller.dispose();
    expect(target.pulses).toEqual([true, false]);
    expect(clock.pendingCount()).toBe(0);
    controller.dispose();

    clock.setTime(21);
    expect(controller.trigger('progress-up', target)).toBe('pulse');
    expect(target.pulses).toEqual([true, false, true]);
    clock.advance(HAPTIC_PULSE_MS);
    expect(target.pulses).toEqual([true, false, true, false]);
  });
});
