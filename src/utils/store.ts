/** A value that outlives the components that show it. For `useSyncExternalStore`. */
export interface Store<T> {
  get: () => T;
  /** Every change gives a new value. Nothing is told when it is still the same one. */
  set: (next: (current: T) => T) => void;
  subscribe: (listener: () => void) => () => void;
}
export function createStore<T>(value: T): Store<T> {
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      const changed = next(value);
      if (Object.is(changed, value)) return;
      value = changed;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
