import { Component, type ErrorInfo, type ReactNode } from 'react';

/** A page's code file couldn't be downloaded: usually a new version went out and the old file is gone. */
const isLoadError = (e: unknown) => e instanceof Error && /dynamically imported module|Importing a module script failed|Failed to fetch|error loading dynamically|ChunkLoadError/i.test(e.message);

/**
 * When something on a page fails while drawing, show what happened in that spot (with a way to try
 * again) instead of the whole app going blank. Navigation and the rest of the app keep working;
 * `resetKey` changing (another page opened) clears it.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string; where?: string; full?: boolean }, { error: unknown; key?: string }> {
  state: { error: unknown; key?: string } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  static getDerivedStateFromProps(props: { resetKey?: string }, state: { error: unknown; key?: string }) {
    // opening another page starts over
    if (props.resetKey !== state.key) return { error: null, key: props.resetKey };
    return null;
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(`[${this.props.where ?? 'app'}] crashed while drawing`, error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const update = isLoadError(error);
    const detail = error instanceof Error ? error.message : String(error);
    return (
      <div className={this.props.full ? 'center-screen' : 'crash'} role="alert">
        <div className="crash-box">
          <h2 className="crash-title">{update ? 'Encore was updated' : 'Something went wrong here'}</h2>
          <p className="muted">{update ? 'Reload to get the new version.' : 'This part of Encore hit an error. Your history and wrappeds are safe; nothing was changed.'}</p>
          <div className="crash-actions">
            {!update && (
              <button className="btn" onClick={() => this.setState({ error: null })}>
                Try again
              </button>
            )}
            <button className="btn primary" onClick={() => location.reload()}>
              Reload
            </button>
          </div>
          {!update && (
            <details className="crash-detail">
              <summary className="muted small">Details</summary>
              <code>{detail}</code>
            </details>
          )}
        </div>
      </div>
    );
  }
}
