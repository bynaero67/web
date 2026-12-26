import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { apiFetch } from '../../lib/api';
import {
  DEFAULT_TOGGLE_STYLE,
  normalizeToggleStyle,
  type GlobalToggleStyle,
} from '../../lib/toggleStyles';

const STORAGE_CACHE_KEY = 'naero_toggle_style_cache';

interface ToggleStyleContextValue {
  toggleStyle: GlobalToggleStyle;
  setToggleStyle: (style: GlobalToggleStyle) => void;
  refreshToggleStyle: () => Promise<void>;
}

const ToggleStyleContext = createContext<ToggleStyleContextValue>({
  toggleStyle: DEFAULT_TOGGLE_STYLE,
  setToggleStyle: () => undefined,
  refreshToggleStyle: async () => undefined,
});

function readCachedStyle(): GlobalToggleStyle {
  try {
    return normalizeToggleStyle(window.localStorage.getItem(STORAGE_CACHE_KEY));
  } catch {
    return DEFAULT_TOGGLE_STYLE;
  }
}

function writeCachedStyle(style: GlobalToggleStyle) {
  try {
    window.localStorage.setItem(STORAGE_CACHE_KEY, style);
  } catch {
    // Ignore storage access errors
  }
}

export function ToggleStyleProvider({ children }: { children: ReactNode }) {
  const [toggleStyle, setToggleStyleState] = useState<GlobalToggleStyle>(() =>
    typeof window === 'undefined' ? DEFAULT_TOGGLE_STYLE : readCachedStyle()
  );

  const setToggleStyle = useCallback((next: GlobalToggleStyle) => {
    const normalized = normalizeToggleStyle(next);
    setToggleStyleState(normalized);
    writeCachedStyle(normalized);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.naeroToggleStyle = normalized;
    }
  }, []);

  const refreshToggleStyle = useCallback(async () => {
    const res = await apiFetch<{ toggleStyle?: string }>('/api/app/config');
    if (res.ok && res.data.toggleStyle) {
      const normalized = normalizeToggleStyle(res.data.toggleStyle);
      setToggleStyleState(normalized);
      writeCachedStyle(normalized);
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.naeroToggleStyle = normalized;
      }
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.naeroToggleStyle = toggleStyle;
    }
  }, [toggleStyle]);

  useEffect(() => {
    void refreshToggleStyle();
  }, [refreshToggleStyle]);

  return (
    <ToggleStyleContext.Provider value={{ toggleStyle, setToggleStyle, refreshToggleStyle }}>
      {children}
    </ToggleStyleContext.Provider>
  );
}

export function useToggleStyle() {
  return useContext(ToggleStyleContext);
}
