/**
 * Undo / redo engine with transaction coalescing (PROJECT_SPEC FR-7).
 *
 * Generic and pure: every function returns a new HistoryState and never mutates. The studio store
 * keeps the present document beside this state and calls these functions around document edits.
 *
 * Transactions: a continuous gesture (slider drag, trim, clip drag) calls `beginTransaction` on
 * pointerdown and `commitTransaction` on pointerup. Edits in between change the present without
 * recording; the commit records the pre-gesture value once, so the whole gesture is one undo step.
 * Transactions nest (only the outermost commit records), and a gesture that changed nothing
 * records nothing.
 */

export const HISTORY_LIMIT = 50;

export interface HistoryState<T> {
  /** Earlier values, oldest first. At most `limit` entries. */
  readonly past: readonly T[];
  /** Values undone and available to redo, nearest first. */
  readonly future: readonly T[];
  /** The present as it was when the outermost open transaction began. */
  readonly transactionBase: T | null;
  readonly transactionDepth: number;
}

export type Equality<T> = (a: T, b: T) => boolean;

export function createHistory<T>(): HistoryState<T> {
  return { past: [], future: [], transactionBase: null, transactionDepth: 0 };
}

export function isInTransaction<T>(history: HistoryState<T>): boolean {
  return history.transactionDepth > 0;
}

export function canUndo<T>(history: HistoryState<T>): boolean {
  return history.past.length > 0 || isInTransaction(history);
}

export function canRedo<T>(history: HistoryState<T>): boolean {
  return history.future.length > 0;
}

function pushBounded<T>(stack: readonly T[], value: T, limit: number): T[] {
  const next = [...stack, value];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

/**
 * Records that `previous` was just replaced. Clears the redo stack. Inside a transaction this does
 * nothing: the transaction's base is recorded once, at commit.
 */
export function recordChange<T>(
  history: HistoryState<T>,
  previous: T,
  limit = HISTORY_LIMIT,
): HistoryState<T> {
  if (isInTransaction(history)) return history;
  return { ...history, past: pushBounded(history.past, previous, limit), future: [] };
}

export function beginTransaction<T>(history: HistoryState<T>, present: T): HistoryState<T> {
  if (isInTransaction(history)) {
    return { ...history, transactionDepth: history.transactionDepth + 1 };
  }
  return { ...history, transactionBase: present, transactionDepth: 1 };
}

/** Closes one level. The outermost commit records the base, unless the present equals it. */
export function commitTransaction<T>(
  history: HistoryState<T>,
  present: T,
  isEqual: Equality<T>,
  limit = HISTORY_LIMIT,
): HistoryState<T> {
  if (!isInTransaction(history)) return history;
  if (history.transactionDepth > 1) {
    return { ...history, transactionDepth: history.transactionDepth - 1 };
  }
  const base = history.transactionBase;
  const closed: HistoryState<T> = { ...history, transactionBase: null, transactionDepth: 0 };
  if (base === null || isEqual(base, present)) return closed;
  return { ...closed, past: pushBounded(history.past, base, limit), future: [] };
}

/** Closes every open level at once (used before undo/redo and when a gesture is interrupted). */
export function commitAllTransactions<T>(
  history: HistoryState<T>,
  present: T,
  isEqual: Equality<T>,
  limit = HISTORY_LIMIT,
): HistoryState<T> {
  if (!isInTransaction(history)) return history;
  return commitTransaction({ ...history, transactionDepth: 1 }, present, isEqual, limit);
}

/** Abandons the open transaction. `restore` is the value to put back as the present (or null). */
export function cancelTransaction<T>(history: HistoryState<T>): {
  history: HistoryState<T>;
  restore: T | null;
} {
  return {
    history: { ...history, transactionBase: null, transactionDepth: 0 },
    restore: history.transactionBase,
  };
}

export interface HistoryStep<T> {
  history: HistoryState<T>;
  present: T;
}

/** Steps back once. An open transaction is committed first, so undo reverts the whole gesture. */
export function undo<T>(
  history: HistoryState<T>,
  present: T,
  isEqual: Equality<T>,
  limit = HISTORY_LIMIT,
): HistoryStep<T> | null {
  const settled = commitAllTransactions(history, present, isEqual, limit);
  if (settled.past.length === 0) return null;
  const previous = settled.past[settled.past.length - 1] as T;
  return {
    history: { ...settled, past: settled.past.slice(0, -1), future: [present, ...settled.future] },
    present: previous,
  };
}

export function redo<T>(
  history: HistoryState<T>,
  present: T,
  isEqual: Equality<T>,
  limit = HISTORY_LIMIT,
): HistoryStep<T> | null {
  const settled = commitAllTransactions(history, present, isEqual, limit);
  if (settled.future.length === 0) return null;
  const next = settled.future[0] as T;
  return {
    history: {
      ...settled,
      past: pushBounded(settled.past, present, limit),
      future: settled.future.slice(1),
    },
    present: next,
  };
}
