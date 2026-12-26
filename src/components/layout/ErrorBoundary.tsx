import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Check, ChevronDown, Copy, Home, RefreshCw } from 'lucide-react';
import { BRAND } from '../../lib/brand';
import { ShatterLogo } from '../brand/ShatterLogo';
import { NaeroButton } from '../buttons';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  fullScreen?: boolean;
  onGoHome?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string | null;
  occurredAt: string | null;
  showDetails: boolean;
  copied: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  private copyTimer: number | null = null;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      componentStack: null,
      occurredAt: null,
      showDetails: false,
      copied: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error,
      occurredAt: new Date().toISOString(),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({
      componentStack: info.componentStack || null,
    });
    // Keep console visibility for debugging without exposing secrets.
    console.error('[Naero ErrorBoundary]', error, info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.resetState();
    }
  }

  componentWillUnmount(): void {
    if (this.copyTimer !== null) {
      window.clearTimeout(this.copyTimer);
    }
  }

  private resetState = () => {
    this.setState({
      hasError: false,
      error: null,
      componentStack: null,
      occurredAt: null,
      showDetails: false,
      copied: false,
    });
  };

  private handleReload = () => {
    window.location.reload();
  };

  private handleGoHome = () => {
    this.resetState();
    if (this.props.onGoHome) {
      this.props.onGoHome();
      return;
    }
    window.location.href = '/';
  };

  private handleCopyDetails = async () => {
    const route = typeof window !== 'undefined' ? window.location.pathname : '/';
    const summary = [
      `${BRAND.name} Crash Report`,
      `Route: ${route}`,
      `Time: ${this.state.occurredAt || new Date().toISOString()}`,
      `Error: ${this.state.error?.name || 'Error'}: ${this.state.error?.message || 'Unknown error'}`,
      this.state.error?.stack ? `\nStack:\n${this.state.error.stack.split('\n').slice(0, 8).join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(summary);
      this.setState({ copied: true });
      if (this.copyTimer !== null) {
        window.clearTimeout(this.copyTimer);
      }
      this.copyTimer = window.setTimeout(() => {
        this.setState({ copied: false });
      }, 2000);
    } catch {
      // Clipboard API may be blocked in restricted iframes.
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { error, componentStack, occurredAt, showDetails, copied } = this.state;
    const isFullScreen = this.props.fullScreen ?? false;
    const route = typeof window !== 'undefined' ? window.location.pathname : '/';

    return (
      <section
        role="alert"
        className={`relative flex flex-col items-center justify-center overflow-hidden bg-[#08090B] px-5 py-12 ${
          isFullScreen ? 'min-h-screen' : 'min-h-[calc(100vh-4rem)]'
        }`}
      >
        {/* Architectural grid matching Naero chrome */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.15]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
            maskImage: 'radial-gradient(ellipse 65% 60% at 50% 50%, #000 10%, transparent 100%)',
            WebkitMaskImage:
              'radial-gradient(ellipse 65% 60% at 50% 50%, #000 10%, transparent 100%)',
          }}
        />

        {/* Restrained muted crimson focal glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute h-[420px] w-[420px] rounded-full blur-[115px] opacity-25"
          style={{
            background:
              'radial-gradient(circle, rgba(181, 31, 50,0.5) 0%, rgba(11, 11, 13,0) 70%)',
          }}
        />

        <div className="relative z-10 w-full max-w-[490px] rounded-2xl border border-[#24262B] bg-[#18191E]/95 px-6 py-8 sm:px-9 sm:py-10 shadow-[0_28px_80px_rgba(0,0,0,0.65)] backdrop-blur-md">
          {/* Subtle top sheen */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#B51F32]/55 to-transparent"
          />

          {/* Brand mark */}
          <div className="mb-6 flex items-center justify-center gap-2.5 text-[#D8D8D5]">
            <ShatterLogo size="xs" />
            <span className="font-display text-xs font-medium tracking-[0.18em] text-[#D8D8D5]">
              {BRAND.name}
            </span>
          </div>

          {/* Orbital error emblem */}
          <div className="relative mx-auto mb-6 flex h-20 w-20 items-center justify-center">
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              className="absolute inset-0 h-full w-full"
            >
              <circle
                cx="50"
                cy="50"
                r="44"
                fill="#141518"
                stroke="#B51F32"
                strokeOpacity="0.35"
                strokeWidth="2"
              />
              <circle
                cx="50"
                cy="50"
                r="36"
                fill="none"
                stroke="#B51F32"
                strokeOpacity="0.16"
                strokeWidth="1"
                strokeDasharray="3 6"
              />
            </svg>
            <AlertTriangle className="relative h-8 w-8 text-[#B51F32]" aria-hidden="true" />
          </div>

          <div className="space-y-2.5 text-center">
            <h1
              className="font-display text-2xl font-semibold tracking-tight text-[#F2F1ED] sm:text-[26px]"
              style={{ textWrap: 'balance' }}
            >
              Something broke on our end.
            </h1>
            <p className="text-sm leading-relaxed text-[#D8D8D5]">
              Your account and keys are safe. Reload this page or head back home to keep going.
            </p>
          </div>

          {/* Actions */}
          <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <NaeroButton
              variant="primary"
              size="md"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={this.handleReload}
            >
              Reload Page
            </NaeroButton>
            <NaeroButton
              variant="secondary"
              size="md"
              leftIcon={<Home className="h-4 w-4" />}
              onClick={this.handleGoHome}
            >
              Back to Home
            </NaeroButton>
          </div>

          {/* Quiet utility row */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-[#24262B] pt-5 text-xs">
            <button
              type="button"
              onClick={this.handleCopyDetails}
              className="inline-flex items-center gap-1.5 whitespace-nowrap text-[#D8D8D5] transition-colors hover:text-[#F2F1ED] cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#F2F1ED]" aria-hidden="true" />
                  <span className="text-[#F2F1ED]">Copied details</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy error details</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => this.setState((prev) => ({ showDetails: !prev.showDetails }))}
              aria-expanded={showDetails}
              className="inline-flex items-center gap-1 whitespace-nowrap text-[#666A73] transition-colors hover:text-[#D8D8D5] cursor-pointer"
            >
              <span>{showDetails ? 'Hide details' : 'Technical details'}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-200 ${
                  showDetails ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>
          </div>

          {showDetails && (
            <div className="mt-4 rounded-xl border border-[#24262B] bg-[#08090B] p-3.5 text-left font-mono text-[11px] leading-relaxed text-[#D8D8D5]">
              <p className="text-[#F2F1ED] break-words">
                {error?.name || 'Error'}: {error?.message || 'Unexpected rendering error'}
              </p>
              <p className="mt-1.5 text-[#666A73] tabular-nums">
                Route: {route} · {occurredAt}
              </p>
              {componentStack && (
                <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words text-[10px] text-[#666A73]">
                  {componentStack.trim().split('\n').slice(0, 6).join('\n')}
                </pre>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }
}
