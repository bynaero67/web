import { useCallback, useEffect, useState } from 'react';

export function usePersistentState<T>(
  defaultValue: T,
  persistKey?: string
): [T, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    if (!persistKey || typeof window === 'undefined') return defaultValue;
    try {
      const raw = window.localStorage.getItem(`naero_ui_${persistKey}`);
      if (raw !== null) {
        return JSON.parse(raw) as T;
      }
    } catch {
      // ignore storage read error
    }
    return defaultValue;
  });

  useEffect(() => {
    if (!persistKey || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(`naero_ui_${persistKey}`, JSON.stringify(value));
    } catch {
      // ignore quota error
    }
  }, [persistKey, value]);

  const updateValue = useCallback((next: T | ((prev: T) => T)) => {
    setValue(next);
  }, []);

  return [value, updateValue];
}
