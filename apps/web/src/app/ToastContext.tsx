import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Toast } from '../components/Toast';
import { dismissToast, emptyToastState, pushToast, type ToastInput } from './toastQueue';

const TOAST_MS = 3000;

const ToastContext = createContext<{ show: (input: ToastInput) => void }>({ show: () => undefined });

export function useToast(): { show: (input: ToastInput) => void } {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(emptyToastState);
  const idRef = useRef(0);
  const timer = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const show = useCallback((input: ToastInput) => {
    idRef.current += 1;
    const id = idRef.current;
    setState((current) => pushToast(current, input, id));
    clearTimer();
    timer.current = window.setTimeout(() => setState((current) => dismissToast(current, id)), TOAST_MS);
  }, [clearTimer]);

  useEffect(() => clearTimer, [clearTimer]);

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <Toast message={state.current} />
    </ToastContext.Provider>
  );
}
