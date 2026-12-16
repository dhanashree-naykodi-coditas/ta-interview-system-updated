import { useEffect, useMemo, useRef, useState } from 'react';

/** True once `active` has been true for `delayMs`. Used to show a skeleton only after 300 ms. */
export function useDelayedFlag(active: boolean, delayMs: number): boolean {
  const [flag, setFlag] = useState(false);
  useEffect(() => {
    if (!active) {
      setFlag(false);
      return;
    }
    const timer = setTimeout(() => setFlag(true), delayMs);
    return () => clearTimeout(timer);
  }, [active, delayMs]);
  return flag;
}

/** `value` once it has stopped changing for `delayMs`, so a search runs after typing, not on each key. */
export function useDebounced<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

/** The function `useIntentKey` returns: `keyFor(body)` gives the key, `keyFor.settle()` ends the intent. */
export interface IntentKey {
  (body: unknown): string;
  /** Call after the action succeeded, so the same text sent again later is a new action with a new key. */
  settle: () => void;
}

/**
 * The Idempotency-Key for one user intent (docs/api-specification.md section 4). Returns a function
 * that gives the key for a body: the same key on a retry or after acknowledging a warning, so the
 * server does the action once, and a new key when the body changed, because the server refuses one
 * key with two bodies. Leave `confirm` out of the body you pass, so acknowledging keeps the key.
 *
 * Call `settle()` once the action has succeeded and the form stays on screen. Without it, typing
 * the same text again would reuse the key and the server would replay the first answer instead of
 * doing, or refusing, the second action.
 */
export function useIntentKey(): IntentKey {
  const current = useRef<{ key: string; body: string } | null>(null);
  return useMemo(() => {
    const keyFor = ((body: unknown) => {
      const text = JSON.stringify(body);
      if (current.current?.body !== text)
        current.current = { key: crypto.randomUUID(), body: text };
      return current.current.key;
    }) as IntentKey;
    keyFor.settle = () => {
      current.current = null;
    };
    return keyFor;
  }, []);
}
