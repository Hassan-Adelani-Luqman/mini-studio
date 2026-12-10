/** Non-blocking notifications (feedback like "nothing to split", keymap switch summaries). */
import { create } from 'zustand';
import { createId } from '../utils/id';

export type ToastTone = 'info' | 'success' | 'warning';

export interface Toast {
  id: string;
  message: string;
  tone: ToastTone;
  durationMs: number;
  action?: { label: string; run: () => void };
}

interface ToastState {
  toasts: Toast[];
  push: (toast: Pick<Toast, 'message'> & Partial<Omit<Toast, 'id' | 'message'>>) => string;
  dismiss: (id: string) => void;
}

const MAX_TOASTS = 3;

export const useToastStore = create<ToastState>()((set) => ({
  toasts: [],
  push: (toast) => {
    const id = createId('toast');
    const next: Toast = { tone: 'info', durationMs: 3200, ...toast, id };
    set((state) => ({
      toasts: [...state.toasts.filter((existing) => existing.message !== toast.message), next].slice(
        -MAX_TOASTS,
      ),
    }));
    return id;
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));

export function showToast(
  message: string,
  options: Partial<Omit<Toast, 'id' | 'message'>> = {},
): string {
  return useToastStore.getState().push({ message, ...options });
}
