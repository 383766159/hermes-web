import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './Button';

interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full w-full items-center justify-center p-8">
          <div className="glass-card max-w-md rounded-2xl p-6 text-center space-y-3 border-[var(--err)]/35">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--err-soft)] text-[var(--err)]">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">页面渲染发生异常</h2>
            <p className="text-xs font-mono-code text-[var(--text-secondary)] break-words">
              {this.state.error.message}
            </p>
            <Button variant="primary" size="sm" onClick={() => this.setState({ error: null })}>
              <RefreshCw className="w-3.5 h-3.5" /> 重新加载视图
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
