import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 打开的弹层：Esc 关闭、Tab 留在弹层里、关闭后把焦点还给触发元素。
 * 传 open=false 时不做任何事；容器节点的 ref 必须挂在弹层上。
 */
export function useDialogA11y<T extends HTMLElement>(
  open: boolean,
  onClose: () => void,
): RefObject<T | null> {
  const containerRef = useRef<T | null>(null);
  const closeRef = useRef(onClose);
  const openerRef = useRef<HTMLElement | null>(null);
  closeRef.current = onClose;

  // 打开那一帧的 activeElement 才是触发元素；QuickAdd 的 autoFocus 会在
  // effect 之前把焦点移进输入框，所以这里在 render 时先记下来。
  if (open && openerRef.current === null && document.activeElement instanceof HTMLElement) {
    openerRef.current = document.activeElement;
  }
  if (!open) {
    openerRef.current = null;
  }

  useEffect(() => {
    if (!open) {
      return;
    }
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    const previous = openerRef.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const focusables = (): HTMLElement[] =>
      [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (node) => node.getClientRects().length > 0 && node.getAttribute('aria-hidden') !== 'true',
      );
    const firstFocusable = focusables()[0];
    if (!container.contains(document.activeElement) && firstFocusable !== undefined) {
      firstFocusable.focus();
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      // 中文输入法组字时按 Esc 是取消候选，不能顺手把整个弹层关掉。
      if (event.isComposing || event.keyCode === 229) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const items = focusables();
      const first = items[0];
      const last = items[items.length - 1];
      if (first === undefined || last === undefined) {
        event.preventDefault();
        return;
      }
      const active = document.activeElement;
      if (active === null || !container.contains(active)) {
        event.preventDefault();
        first.focus();
        return;
      }
      if (active === container) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (previous !== null && document.contains(previous)) {
        previous.focus();
      }
      openerRef.current = null;
    };
  }, [open]);

  return containerRef;
}
