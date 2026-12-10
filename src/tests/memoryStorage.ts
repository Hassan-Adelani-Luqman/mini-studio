import type { StateStorage } from 'zustand/middleware';

/** In-memory StateStorage so store tests never share state through localStorage. */
export function createMemoryStorage(initial: Record<string, string> = {}): StateStorage & {
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (name) => data.get(name) ?? null,
    setItem: (name, value) => {
      data.set(name, value);
    },
    removeItem: (name) => {
      data.delete(name);
    },
  };
}
