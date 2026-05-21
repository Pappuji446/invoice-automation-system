import React, { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error in ErrorBoundary:', error, errorInfo);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleGoHome = () => {
    window.location.href = '/';
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 text-center">
          <div className="w-full max-w-md rounded-xl border border-border bg-surface p-8 shadow-2xl transition-all duration-300 hover:shadow-red/5">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red/10 text-red mb-6 animate-pulse">
              <svg
                className="h-7 w-7"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </svg>
            </div>
            
            <h1 className="text-xl font-semibold text-text-primary tracking-tight mb-2">
              Application Error Encountered
            </h1>
            
            <p className="text-sm text-text-secondary mb-6 leading-relaxed">
              We encountered a rendering or runtime error. This might happen if the backend service is offline or returned unexpected data structures.
            </p>

            {this.state.error && (
              <div className="mb-6 rounded-md bg-bg p-3 text-left border border-border max-h-32 overflow-auto font-mono text-[11px] text-red select-all">
                {this.state.error.toString()}
              </div>
            )}

            <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <button
                onClick={this.handleReload}
                className="infra-btn-primary flex items-center justify-center gap-1.5 px-5 py-2.5 font-semibold text-xs tracking-wide rounded cursor-pointer"
              >
                <svg
                  className="h-3.5 w-3.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 1121.21 7.89M9 11l3-3 3 3m-3-3v12"
                  />
                </svg>
                Reload Application
              </button>
              
              <button
                onClick={this.handleGoHome}
                className="infra-btn-secondary px-5 py-2.5 font-semibold text-xs tracking-wide rounded cursor-pointer"
              >
                Go to Dashboard
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
