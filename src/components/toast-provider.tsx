'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { DashboardIcon } from './dashboard-icon';

export type ToastTone = 'success' | 'error' | 'info';

export type ToastItem = {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
};

type ToastInput = {
  title: string;
  description?: string;
  durationMs?: number;
};

type ToastContextValue = {
  notify: (tone: ToastTone, input: ToastInput | string) => void;
  success: (input: ToastInput | string) => void;
  error: (input: ToastInput | string) => void;
  info: (input: ToastInput | string) => void;
  dismiss: (id: string) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

const fallbackToast: ToastContextValue = {
  notify: () => undefined,
  success: () => undefined,
  error: () => undefined,
  info: () => undefined,
  dismiss: () => undefined,
};

export function useToast(): ToastContextValue {
  return useContext(ToastContext) ?? fallbackToast;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef<Map<string, number>>(new Map());
  const nextId = useRef(0);

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (tone: ToastTone, input: ToastInput | string) => {
      const normalized = typeof input === 'string' ? { title: input } : input;
      const id =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `toast-${Date.now()}-${++nextId.current}`;
      setToasts((current) => [
        ...current.slice(-3),
        { id, tone, title: normalized.title, description: normalized.description },
      ]);
      const duration = normalized.durationMs ?? (tone === 'error' ? 6500 : 4500);
      const timer = window.setTimeout(() => dismiss(id), duration);
      timers.current.set(id, timer);
    },
    [dismiss],
  );

  useEffect(() => {
    const timerMap = timers.current;
    return () => {
      for (const timer of timerMap.values()) window.clearTimeout(timer);
      timerMap.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      notify,
      success: (input) => notify('success', input),
      error: (input) => notify('error', input),
      info: (input) => notify('info', input),
      dismiss,
    }),
    [notify, dismiss],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-viewport" aria-live="polite" aria-label="Notifications">
        {toasts.map((item) => (
          <div
            key={item.id}
            className={`toast-card toast-${item.tone}`}
            role={item.tone === 'error' ? 'alert' : 'status'}
          >
            <span className="toast-card-icon" aria-hidden="true">
              <DashboardIcon
                name={
                  item.tone === 'success' ? 'check' : item.tone === 'error' ? 'alert' : 'sparkle'
                }
                size={16}
              />
            </span>
            <div className="toast-card-body">
              <strong>{item.title}</strong>
              {item.description && <p>{item.description}</p>}
            </div>
            <button
              type="button"
              className="toast-card-close"
              aria-label="Dismiss notification"
              onClick={() => dismiss(item.id)}
            >
              <DashboardIcon name="close" size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
