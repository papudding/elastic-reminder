import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { scrollCompensation } from '../app/refreshLock';

export interface RefreshErrorNoticeProps {
  message: string | null;
  afterRef: RefObject<HTMLElement | null>;
}

/** 取插入点下方首个实际渲染的内容块作为可见锚点：跳过提示条自身、display:none 与零高元素。 */
function resolveAnchor(after: HTMLElement | null, notice: HTMLElement | null): HTMLElement | null {
  if (after === null) {
    return null;
  }
  let el = after.nextElementSibling as HTMLElement | null;
  while (el !== null) {
    if (el !== notice) {
      const display = window.getComputedStyle(el).display;
      if (display !== 'none' && el.getBoundingClientRect().height > 0) {
        return el;
      }
    }
    el = el.nextElementSibling as HTMLElement | null;
  }
  return null;
}

/**
 * 刷新失败提示条插入/移除时，在绘制前按可见锚点差值复位滚动位置。
 * hook 每次提交都跑（不设依赖数组），隐藏页签期间锚点不可测时保留旧快照不覆盖。
 */
export function useAnchorScrollCompensation(
  visible: boolean,
  afterRef: RefObject<HTMLElement | null>,
  noticeRef?: RefObject<HTMLElement | null>,
): void {
  const prevRef = useRef<{ visible: boolean; top: number } | null>(null);

  useLayoutEffect(() => {
    const anchor = resolveAnchor(afterRef.current, noticeRef?.current ?? null);
    if (anchor === null) {
      return;
    }
    const afterTop = anchor.getBoundingClientRect().top;
    const prev = prevRef.current;
    if (prev !== null && prev.visible !== visible) {
      const delta = scrollCompensation({
        scrollY: window.scrollY,
        beforeTop: prev.top,
        afterTop,
        inserted: visible,
      });
      if (delta !== 0) {
        window.scrollBy({ top: delta, behavior: 'instant' });
        const settled = resolveAnchor(afterRef.current, noticeRef?.current ?? null);
        prevRef.current = {
          visible,
          top: settled === null ? afterTop : settled.getBoundingClientRect().top,
        };
        return;
      }
    }
    prevRef.current = { visible, top: afterTop };
  });

  useEffect(() => {
    const remeasure = (): void => {
      const anchor = resolveAnchor(afterRef.current, noticeRef?.current ?? null);
      const prev = prevRef.current;
      if (anchor === null || prev === null) {
        return;
      }
      prevRef.current = { visible: prev.visible, top: anchor.getBoundingClientRect().top };
    };
    window.addEventListener('scroll', remeasure, { passive: true });
    window.addEventListener('resize', remeasure, { passive: true });
    return () => {
      window.removeEventListener('scroll', remeasure);
      window.removeEventListener('resize', remeasure);
    };
  }, [afterRef, noticeRef]);
}

/** 页内粘性刷新失败条：始终挂载，message 为空返回 null；非空挂载为 section.page 的直接子元素。 */
export function RefreshErrorNotice({ message, afterRef }: RefreshErrorNoticeProps) {
  const noticeRef = useRef<HTMLDivElement | null>(null);
  const visible = message !== null && message.trim() !== '';
  useAnchorScrollCompensation(visible, afterRef, noticeRef);
  if (!visible) {
    return null;
  }
  return (
    <div ref={noticeRef} className="notice notice-error refresh-error" role="alert">
      {message}
    </div>
  );
}
