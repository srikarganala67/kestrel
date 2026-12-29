import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected rendering error.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Kestrel SSA boundary caught error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[100svh] w-full items-center justify-center bg-[#000000] p-6 text-[#f5f5f5]">
          <div className="max-w-md rounded-[14px] border border-[rgba(255,255,255,0.12)] bg-[#181818] p-6 shadow-2xl">
            <h1 className="text-[18px] font-medium tracking-[-0.01em]">Display recovery needed</h1>
            <p className="mt-2 text-[13px] leading-relaxed text-[#b5b5b5]">
              Kestrel caught a runtime error while rendering the workspace. Reloading usually restores normal operation.
            </p>
            <p className="mt-3 rounded-[8px] bg-[#000000] p-2.5 font-mono text-[11px] text-[#f08689]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary-light mt-5 inline-flex h-9 cursor-pointer items-center justify-center rounded-[8px] px-4 text-[13px] font-medium"
            >
              Reload application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
