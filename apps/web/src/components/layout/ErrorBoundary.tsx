import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Home, RefreshCw } from 'lucide-react';
import { Button, ErrorState } from '../ui/primitives';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

/**
 * Application-level React error boundary.
 * Never displays raw stack traces or internal exception details to end users.
 */
export class ErrorBoundary extends Component<Props, State> {
  public override state: State = { hasError: false };

  public static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  public override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Internal error traces are intentionally suppressed from user-facing UI and console leaks.
  }

  private handleReset = (): void => {
    this.setState({ hasError: false });
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleGoHome = (): void => {
    this.setState({ hasError: false });
    window.location.assign('/');
  };

  public override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center gap-4 p-6">
          <ErrorState
            title="Unable to display this view"
            message="We hit an unexpected issue displaying this page. Your account data and cart remain safe on the server."
            onRetry={this.handleReset}
          />
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={this.handleReload}
            >
              Reload page
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Home className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={this.handleGoHome}
            >
              Go home
            </Button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
