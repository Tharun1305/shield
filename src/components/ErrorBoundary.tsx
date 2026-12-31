import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { ShieldLogo } from './ShieldLogo';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected display error.' };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error captured cleanly by UI boundary.
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="flex min-h-[100dvh] w-full flex-col items-center justify-center px-6 text-center"
          style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
        >
          <ShieldLogo size={48} className="mb-4" />
          <h1 className="heading-section">Something went wrong</h1>
          <p className="mt-2 max-w-sm text-sm" style={{ color: 'var(--text-secondary)' }}>
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 inline-flex min-h-[48px] items-center gap-2 rounded-full px-6 text-sm font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <RefreshCw className="h-4 w-4" />
            Reload SHIELD
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
