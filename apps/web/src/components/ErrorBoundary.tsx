import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Icon } from '../icons/Icon';
import { useWorkbenchStore } from '../store/workbench';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
  errorInfo: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, errorInfo: '' };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({ errorInfo: info.componentStack ?? '' });
    console.error('Workbench render error caught by ErrorBoundary:', error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleRecoverDemo = (): void => {
    void useWorkbenchStore.getState().loadDemoWorld('differentiation')
      .catch(() => undefined)
      .finally(() => {
        this.setState({ error: null, errorInfo: '' });
      });
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="error-boundary-wrap">
        <div className="error-card" role="alert">
          <div className="row" style={{ gap: 10, marginBottom: 10, color: 'var(--coral)' }}>
            <Icon name="error" size={24} />
            <h2 style={{ margin: 0, fontSize: 18, color: '#ffe4e6' }}>工作台界面遇到渲染异常</h2>
          </div>
          <p className="sub" style={{ fontSize: 13, lineHeight: 1.65 }}>
            深海模拟引擎与本地分支存档彼此隔离，此界面错误不会破坏已保存的时间线。你可以重新载入界面，或载入安全的演示世界继续实验。
          </p>
          <div className="log-box" style={{ maxHeight: 140, marginBottom: 14, color: '#fecdd3' }}>
            {this.state.error.message}
            {this.state.errorInfo ? `\n${this.state.errorInfo.slice(0, 600)}` : ''}
          </div>
          <div className="row-wrap">
            <button type="button" className="btn btn-primary" onClick={this.handleReload}>
              <Icon name="refresh" size={16} />
              重新载入界面
            </button>
            <button type="button" className="btn" onClick={this.handleRecoverDemo}>
              <Icon name="play" size={16} />
              恢复演示世界并继续
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
