import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** Shown instead of the children after one of them threw while rendering. */
  fallback: ReactNode | ((error: unknown) => ReactNode);
  /** Another value (the widget was edited, another page opened) tries the children again. */
  resetKey?: unknown;
  /** Tries them again after so long, ms: for an error that may come from the data of the moment. */
  retryMs?: number;
}

interface State {
  failed: { error: unknown } | null;
  resetKey: unknown;
}

/**
 * Keeps an error in one part of a page from taking the rest with it: without one, React removes the
 * whole page. A class, because there is no hook for this.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: null, resetKey: this.props.resetKey };
  private retry: ReturnType<typeof setTimeout> | undefined;

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { failed: { error } };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return Object.is(props.resetKey, state.resetKey) ? null : { failed: null, resetKey: props.resetKey };
  }

  componentDidCatch(_error: unknown, _info: ErrorInfo) {
    // React has logged the error itself.
    if (this.props.retryMs === undefined) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.setState({ failed: null }), this.props.retryMs);
  }

  componentWillUnmount() {
    clearTimeout(this.retry);
  }

  render() {
    const { failed } = this.state;
    if (!failed) return this.props.children;
    const { fallback } = this.props;
    return typeof fallback === "function" ? fallback(failed.error) : fallback;
  }
}
