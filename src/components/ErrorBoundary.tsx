import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Folio render error:", error, info);
  }

  handleReload = () => {
    this.setState({ error: null });
    window.location.reload();
  };

  handleDismiss = () => {
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <div className="error-boundary">
        <div className="error-boundary-card" role="alert">
          <h1>Something went wrong</h1>
          <p>Folio hit an unexpected display error. Your files were not modified.</p>
          <pre className="error-boundary-detail">
            {this.state.error.message || "Unknown render error"}
          </pre>
          <div className="error-boundary-actions">
            <button className="mac-btn primary" type="button" onClick={this.handleReload}>
              Reload Folio
            </button>
            <button className="mac-btn" type="button" onClick={this.handleDismiss}>
              Try Again
            </button>
          </div>
        </div>
      </div>
    );
  }
}
