import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ConsolePage } from '@/pages/console';

class AppBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application error', error, info.componentStack);
  }
  render() {
    if (this.state.failed)
      return (
        <main className="fatal-error">
          <h1>Не удалось отобразить консоль</h1>
          <p>Обновите страницу. Серверный процесс сохранится.</p>
          <button className="button button-primary" onClick={() => location.reload()}>
            Обновить страницу
          </button>
        </main>
      );
    return this.props.children;
  }
}
export function App() {
  return (
    <AppBoundary>
      <ConsolePage />
    </AppBoundary>
  );
}
