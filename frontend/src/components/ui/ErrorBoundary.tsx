import { Component, type ErrorInfo, type ReactNode } from "react";

import { Button } from "./Button";
import styles from "./ErrorBoundary.module.css";

interface Props {
  children: ReactNode;
  /** Optional custom fallback */
  fallback?: ReactNode;
}
interface State {
  hasError: boolean;
}

/** Catches render errors so one broken component never white-screens the whole app. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Log for developers only; users see the friendly fallback below.
    console.error("Unhandled UI error:", error, info.componentStack);
  }

  private reset = () => this.setState({ hasError: false });

  render() {
    if (!this.state.hasError) return this.props.children;
    if (this.props.fallback) return this.props.fallback;
    return (
      <div role="alert" className={styles.fallback}>
        <h1>Something went wrong</h1>
        <p>
          Sorry, this part of the app crashed. You can try again, or reload the page if the problem
          continues.
        </p>
        <div className={styles.actions}>
          <Button onClick={this.reset}>Try again</Button>
          <Button variant="secondary" onClick={() => window.location.reload()}>
            Reload page
          </Button>
        </div>
      </div>
    );
  }
}
