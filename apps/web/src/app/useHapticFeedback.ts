import { useEffect, useRef } from 'react';
import {
  createHapticFeedback,
  findVerifiedIosProfile,
  HAPTIC_PULSE_CLASS,
  readIosFingerprint,
  type HapticAction,
  type HapticAttemptResult,
  type HapticClock,
  type HapticFeedback,
  type HapticResult,
  type HapticRuntime,
  type HapticTarget,
} from './hapticFeedback';

export type HapticTrigger = (action: HapticAction, button: HTMLButtonElement | null) => HapticResult;

function createBrowserClock(): HapticClock {
  return {
    now: () => performance.now(),
    setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
    clearTimeout: (handle) => window.clearTimeout(handle),
  };
}

function createIosProbe(): HTMLInputElement {
  const probe = document.createElement('input');
  probe.type = 'checkbox';
  probe.setAttribute('switch', '');
  probe.tabIndex = -1;
  probe.setAttribute('aria-hidden', 'true');
  probe.style.position = 'fixed';
  probe.style.left = '-9999px';
  probe.style.width = '1px';
  probe.style.height = '1px';
  probe.style.margin = '0';
  probe.style.padding = '0';
  probe.style.border = '0';
  probe.style.opacity = '0';
  probe.style.pointerEvents = 'none';
  probe.style.overflow = 'hidden';
  document.body.appendChild(probe);
  return probe;
}

function isStandaloneDisplay(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) {
    return true;
  }
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(display-mode: standalone)').matches === true;
  }
  return false;
}

export function useHapticFeedback(): { trigger: HapticTrigger } {
  const controllerRef = useRef<HapticFeedback | null>(null);
  const probeRef = useRef<HTMLInputElement | null>(null);
  const targetsRef = useRef<WeakMap<HTMLButtonElement, HapticTarget> | null>(null);

  if (targetsRef.current === null) {
    targetsRef.current = new WeakMap<HTMLButtonElement, HapticTarget>();
  }

  function targetFor(button: HTMLButtonElement | null): HapticTarget | null {
    if (button === null) {
      return null;
    }
    const targets = targetsRef.current!;
    let target = targets.get(button);
    if (target === undefined) {
      target = {
        get disabled() {
          return button.disabled === true || button.getAttribute('aria-disabled') === 'true';
        },
        pulse(active) {
          button.classList.toggle(HAPTIC_PULSE_CLASS, active);
        },
      };
      targets.set(button, target);
    }
    return target;
  }

  function getIosProbe(): HTMLInputElement {
    const current = probeRef.current;
    if (current !== null && current.isConnected) {
      return current;
    }
    const probe = createIosProbe();
    probeRef.current = probe;
    return probe;
  }

  function triggerIosHaptic(): HapticAttemptResult {
    const probe = getIosProbe();
    const before = probe.checked;
    probe.click();
    return probe.checked !== before;
  }

  function readRuntime(): HapticRuntime {
    const runtime: HapticRuntime = {};
    try {
      if (typeof navigator.vibrate === 'function') {
        const vibrate = navigator.vibrate as (this: Navigator, pattern: number) => boolean;
        runtime.vibrate = (durationMs) => vibrate.call(navigator, durationMs);
      }
    } catch {
      // 读取震动能力失败视为不可用。
    }
    try {
      const fingerprint = readIosFingerprint({
        userAgent: typeof navigator.userAgent === 'string' ? navigator.userAgent : '',
        screenWidth: window.screen.width,
        screenHeight: window.screen.height,
        devicePixelRatio: window.devicePixelRatio,
        standalone: isStandaloneDisplay(),
      });
      if (fingerprint !== null && findVerifiedIosProfile(fingerprint) !== null) {
        runtime.iphone = () => triggerIosHaptic();
      }
    } catch {
      // 读取设备指纹失败视为未命中白名单。
    }
    return runtime;
  }

  if (controllerRef.current === null) {
    controllerRef.current = createHapticFeedback({
      clock: createBrowserClock(),
      getRuntime: readRuntime,
    });
  }

  const trigger: HapticTrigger = (action, button) => {
    const controller = controllerRef.current;
    if (controller === null) {
      return 'ignored';
    }
    return controller.trigger(action, targetFor(button));
  };

  useEffect(
    () => () => {
      controllerRef.current?.dispose();
      const probe = probeRef.current;
      if (probe !== null) {
        probe.remove();
        probeRef.current = null;
      }
    },
    [],
  );

  return { trigger };
}
