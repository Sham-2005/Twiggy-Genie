import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorState } from '../ui/primitives';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public override state: State = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected rendering error occurred.',
    };
  }

  public override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error details intentionally suppressed from leaking internal traces to users.
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, message: '' });
  };

  public override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center p-6">
          <ErrorState
            title="Unable to display this view"
            message={this.state.message}
            onRetry={this.handleReset}
          />
        </main>
      );
    }
    return this.props.children;
  }
}
