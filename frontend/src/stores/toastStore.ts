import { create } from "zustand";

export type ToastKind = "success" | "error" | "info";

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ToastState {
  toasts: Toast[];
  show: (kind: ToastKind, message: string, durationMs?: number) => number;
  dismiss: (id: number) => void;
  clear: () => void;
}

const MAX_TOASTS = 4;
const DEFAULT_DURATION: Record<ToastKind, number> = { success: 4000, info: 5000, error: 8000 };

let nextId = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  show: (kind, message, durationMs = DEFAULT_DURATION[kind]) => {
    const id = nextId++;
    set((s) => {
      const next = [...s.toasts, { id, kind, message }];
      // Drop the oldest if too many are stacked
      while (next.length > MAX_TOASTS) {
        const dropped = next.shift();
        if (dropped) clearTimeout(timers.get(dropped.id));
      }
      return { toasts: next };
    });
    if (durationMs > 0) timers.set(id, setTimeout(() => get().dismiss(id), durationMs));
    return id;
  },
  dismiss: (id) => {
    clearTimeout(timers.get(id));
    timers.delete(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  clear: () => {
    timers.forEach((t) => clearTimeout(t));
    timers.clear();
    set({ toasts: [] });
  },
}));

/** Use outside React components too (e.g. in API interceptors): toast.error("...") */
export const toast = {
  success: (message: string, durationMs?: number) =>
    useToastStore.getState().show("success", message, durationMs),
  error: (message: string, durationMs?: number) =>
    useToastStore.getState().show("error", message, durationMs),
  info: (message: string, durationMs?: number) =>
    useToastStore.getState().show("info", message, durationMs),
};
