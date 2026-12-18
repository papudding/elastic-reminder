import { useCallback, useEffect, useRef, useState } from 'react';

const STORAGE_KEY = 'elastic-reminder.fab-pos';
/** 拖动超过这个距离就不算点击。 */
const DRAG_THRESHOLD = 6;

interface Point {
  x: number;
  y: number;
}

function clamp(point: Point): Point {
  const size = 52;
  // 76 是旧的底部 Tab 高度；胶囊栏改成 95px 后要跟着抬。
  const bottomReserve = 95;
  const maxX = Math.max(8, window.innerWidth - size - 8);
  const maxY = Math.max(8, window.innerHeight - size - bottomReserve);
  return {
    x: Math.min(Math.max(8, point.x), maxX),
    y: Math.min(Math.max(8, point.y), maxY),
  };
}

function readStored(): Point | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      return null;
    }
    const parsed = JSON.parse(raw) as Point;
    return typeof parsed.x === 'number' && typeof parsed.y === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

/** 右下角「+」：默认贴右侧、可拖动，位置记在本机。 */
export function DraggableFab({ onClick }: { onClick: () => void }) {
  const [pos, setPos] = useState<Point | null>(() => readStored());
  const drag = useRef<{ startX: number; startY: number; base: Point; moved: boolean } | null>(null);

  useEffect(() => {
    function onResize(): void {
      setPos((current) => (current === null ? null : clamp(current)));
    }
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const onPointerDown = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      startX: event.clientX,
      startY: event.clientY,
      base: { x: rect.left, y: rect.top },
      moved: false,
    };
  }, []);

  const onPointerMove = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (state === null) {
      return;
    }
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) {
      return;
    }
    state.moved = true;
    setPos(clamp({ x: state.base.x + dx, y: state.base.y + dy }));
  }, []);

  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      const state = drag.current;
      drag.current = null;
      if (state === null) {
        return;
      }
      event.currentTarget.releasePointerCapture(event.pointerId);
      if (!state.moved) {
        onClick();
        return;
      }
      setPos((current) => {
        if (current === null) {
          return current;
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
        return current;
      });
    },
    [onClick],
  );

  return (
    <button
      type="button"
      className={pos === null ? 'fab' : 'fab fab-moved'}
      aria-label="快速记录任务"
      style={pos === null ? undefined : { left: `${pos.x}px`, top: `${pos.y}px` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <span aria-hidden="true">+</span>
    </button>
  );
}
