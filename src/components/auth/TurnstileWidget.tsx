import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { AlertCircle, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn, NAERO_TOKENS } from '../../lib/designSystem';

export interface TurnstilePublicConfig {
  enabled: boolean;
  siteKey: string;
  mode: 'managed';
}

export interface TurnstileWidgetHandle {
  reset: () => void;
}

interface TurnstileWidgetProps {
  action: string;
  onToken: (token: string) => void;
  onExpire?: () => void;
  onError?: (message: string) => void;
  className?: string;
  label?: string;
}

interface TurnstileRenderOptions {
  sitekey: string;
  action?: string;
  theme?: 'dark' | 'light' | 'auto';
  size?: 'normal' | 'compact' | 'flexible';
  appearance?: 'always' | 'execute' | 'interaction-only';
  retry?: 'auto' | 'never';
  'refresh-expired'?: 'auto' | 'manual' | 'never';
  'refresh-timeout'?: 'auto' | 'manual' | 'never';
  callback?: (token: string) => void;
  'error-callback'?: (errorCode?: string) => boolean | void;
  'expired-callback'?: () => void;
  'timeout-callback'?: () => void;
  'unsupported-callback'?: () => void;
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
    __naeroTurnstileOnload?: () => void;
  }
}

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__naeroTurnstileOnload';
const SCRIPT_TIMEOUT_MS = 12_000;

let cachedConfig: TurnstilePublicConfig | null = null;
let configPromise: Promise<TurnstilePublicConfig> | null = null;
let scriptLoadPromise: Promise<TurnstileApi> | null = null;

function readBuildTimeConfig(): TurnstilePublicConfig | null {
  const siteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() || '';
  if (!siteKey) return null;
  return { enabled: true, siteKey, mode: 'managed' };
}

export async function fetchTurnstileConfig(): Promise<TurnstilePublicConfig> {
  if (cachedConfig) return cachedConfig;
  if (configPromise) return configPromise;

  const buildFallback = readBuildTimeConfig();
  const promise: Promise<TurnstilePublicConfig> = apiFetch<{
    turnstile?: Partial<TurnstilePublicConfig>;
  }>('/api/app/config')
    .then((res): TurnstilePublicConfig => {
      if (res.ok && res.data.turnstile && typeof res.data.turnstile.enabled === 'boolean') {
        const next: TurnstilePublicConfig = {
          enabled: Boolean(res.data.turnstile.enabled && res.data.turnstile.siteKey),
          siteKey: res.data.turnstile.siteKey || '',
          mode: 'managed',
        };
        cachedConfig = next;
        return next;
      }
      if (buildFallback) {
        cachedConfig = buildFallback;
        return buildFallback;
      }
      return { enabled: false, siteKey: '', mode: 'managed' };
    })
    .catch((): TurnstilePublicConfig => buildFallback ?? { enabled: false, siteKey: '', mode: 'managed' })
    .finally(() => {
      configPromise = null;
    });

  configPromise = promise;
  return promise;
}

export function useTurnstileConfig(): { config: TurnstilePublicConfig; loading: boolean } {
  const [config, setConfig] = useState<TurnstilePublicConfig>(() => {
    if (cachedConfig) return cachedConfig;
    return readBuildTimeConfig() ?? { enabled: false, siteKey: '', mode: 'managed' };
  });
  const [loading, setLoading] = useState<boolean>(() => !cachedConfig);

  useEffect(() => {
    let active = true;
    void fetchTurnstileConfig().then((resolved) => {
      if (!active) return;
      setConfig(resolved);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  return { config, loading };
}

function loadTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Security check can only run in a browser.'));
  }
  if (window.turnstile && typeof window.turnstile.render === 'function') {
    return Promise.resolve(window.turnstile);
  }
  if (scriptLoadPromise) return scriptLoadPromise;

  scriptLoadPromise = new Promise<TurnstileApi>((resolve, reject) => {
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      scriptLoadPromise = null;
      reject(new Error('Security check timed out while loading.'));
    }, SCRIPT_TIMEOUT_MS);

    const finishOk = () => {
      if (settled) return;
      if (window.turnstile && typeof window.turnstile.render === 'function') {
        settled = true;
        window.clearTimeout(timeoutId);
        resolve(window.turnstile);
      }
    };

    const finishErr = (msg: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      scriptLoadPromise = null;
      reject(new Error(msg));
    };

    window.__naeroTurnstileOnload = finishOk;

    const existing = document.querySelector<HTMLScriptElement>('script[data-naero-turnstile="true"]');
    if (existing) {
      existing.addEventListener('load', finishOk, { once: true });
      existing.addEventListener(
        'error',
        () => finishErr('Unable to load Cloudflare security check.'),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.dataset.naeroTurnstile = 'true';
    script.onerror = () => finishErr('Unable to load security check. Disable content blockers and retry.');
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

type WidgetState = 'idle' | 'loading' | 'ready' | 'verified' | 'expired' | 'error';

export const TurnstileWidget = forwardRef<TurnstileWidgetHandle, TurnstileWidgetProps>(
  function TurnstileWidget(
    { action, onToken, onExpire, onError, className, label = 'Human Verification' },
    ref
  ) {
    const { config, loading: configLoading } = useTurnstileConfig();
    const containerRef = useRef<HTMLDivElement | null>(null);
    const widgetIdRef = useRef<string | null>(null);
    const onTokenRef = useRef(onToken);
    const onExpireRef = useRef(onExpire);
    const onErrorRef = useRef(onError);
    const shouldReduce = useReducedMotion();

    onTokenRef.current = onToken;
    onExpireRef.current = onExpire;
    onErrorRef.current = onError;

    const [widgetState, setWidgetState] = useState<WidgetState>('loading');
    const [statusMessage, setStatusMessage] = useState<string | null>(null);
    const [retrySeed, setRetrySeed] = useState(0);

    const reset = useCallback(() => {
      onTokenRef.current('');
      setStatusMessage(null);
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.reset(widgetIdRef.current);
          setWidgetState('ready');
          return;
        } catch {
          // Fall through to remount widget if reset throws.
        }
      }
      setRetrySeed((n) => n + 1);
    }, []);

    useImperativeHandle(ref, () => ({ reset }), [reset]);

    useEffect(() => {
      if (configLoading) return;
      if (!config.enabled || !config.siteKey) {
        setWidgetState('idle');
        setStatusMessage(null);
        return;
      }

      let cancelled = false;
      setWidgetState('loading');
      setStatusMessage(null);

      void loadTurnstileScript()
        .then((api) => {
          if (cancelled || !containerRef.current) return;

          if (widgetIdRef.current) {
            try {
              api.remove(widgetIdRef.current);
            } catch {
              // ignore cleanup errors
            }
            widgetIdRef.current = null;
          }
          containerRef.current.replaceChildren();

          const id = api.render(containerRef.current, {
            sitekey: config.siteKey,
            action,
            theme: 'dark',
            size: 'flexible',
            appearance: 'always',
            retry: 'auto',
            'refresh-expired': 'auto',
            'refresh-timeout': 'auto',
            callback: (token: string) => {
              if (cancelled) return;
              setWidgetState('verified');
              setStatusMessage(null);
              onTokenRef.current(token);
            },
            'expired-callback': () => {
              if (cancelled) return;
              setWidgetState('expired');
              setStatusMessage('Security check expired. Re-verifying...');
              onTokenRef.current('');
              onExpireRef.current?.();
            },
            'timeout-callback': () => {
              if (cancelled) return;
              setWidgetState('expired');
              setStatusMessage('Security check timed out. Please retry.');
              onTokenRef.current('');
              onExpireRef.current?.();
            },
            'error-callback': (errorCode?: string) => {
              if (cancelled) return true;
              const friendly = errorCode?.startsWith('1102')
                ? 'Security check domain is not authorized for naero.cyou.'
                : 'Security check encountered an error. Tap retry to try again.';
              setWidgetState('error');
              setStatusMessage(friendly);
              onTokenRef.current('');
              onErrorRef.current?.(friendly);
              return true;
            },
            'unsupported-callback': () => {
              if (cancelled) return;
              const msg = 'Your browser does not support this security check. Try a modern browser.';
              setWidgetState('error');
              setStatusMessage(msg);
              onTokenRef.current('');
              onErrorRef.current?.(msg);
            },
          });

          widgetIdRef.current = id;
          setWidgetState('ready');
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          const msg =
            err instanceof Error && err.message
              ? err.message
              : 'Unable to reach security verification. Please retry.';
          setWidgetState('error');
          setStatusMessage(msg);
          onTokenRef.current('');
          onErrorRef.current?.(msg);
        });

      return () => {
        cancelled = true;
        if (widgetIdRef.current && window.turnstile) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // ignore unmount errors
          }
          widgetIdRef.current = null;
        }
      };
    }, [action, config.enabled, config.siteKey, configLoading, retrySeed]);

    if (configLoading || !config.enabled || !config.siteKey) {
      return null;
    }

    return (
      <motion.div
        initial={shouldReduce ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: NAERO_TOKENS.ease }}
        className={cn(
          'rounded-xl bg-[#08090B] border px-3.5 py-3 space-y-2.5 transition-colors duration-200',
          widgetState === 'verified'
            ? 'border-[#B51F32]/35'
            : widgetState === 'error'
              ? 'border-[#B51F32]/35'
              : widgetState === 'expired'
                ? 'border-[#92949A]/35'
                : 'border-[#24262B]',
          className
        )}
      >
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#D8D8D5]">
            {widgetState === 'verified' ? (
              <ShieldCheck className="w-3.5 h-3.5 text-[#F2F1ED]" aria-hidden="true" />
            ) : widgetState === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5 text-[#B51F32]" aria-hidden="true" />
            ) : widgetState === 'loading' ? (
              <Loader2 className="w-3.5 h-3.5 text-[#D8D8D5] animate-spin" aria-hidden="true" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-[#666A73]" aria-hidden="true" />
            )}
            <span className={widgetState === 'verified' ? 'text-[#F2F1ED]' : 'text-[#D8D8D5]'}>
              {widgetState === 'verified' ? 'Verified' : label}
            </span>
          </span>

          {(widgetState === 'error' || widgetState === 'expired') && (
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#F2F1ED] hover:text-white transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
        </div>

        <div
          ref={containerRef}
          className="min-h-[65px] w-full flex items-center justify-center overflow-hidden rounded-lg"
        />

        {statusMessage && (
          <p
            role="alert"
            className={cn(
              'text-[11px] leading-relaxed',
              widgetState === 'error' ? 'text-[#B51F32]' : 'text-[#92949A]'
            )}
          >
            {statusMessage}
          </p>
        )}
      </motion.div>
    );
  }
);
