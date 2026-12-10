import { Component, type ErrorInfo, type ReactNode } from 'react';
import { trackException } from '../utils/appInsights';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  isChunkError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, isChunkError: false };

  static getDerivedStateFromError(error: Error): State {
    const msg = error?.message || '';
    const isChunkError =
      msg.includes('Failed to fetch dynamically imported module') ||
      msg.includes('Importing a module script failed') ||
      msg.includes('Loading chunk');
    return { hasError: true, isChunkError };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    trackException(error);
    console.error('[ErrorBoundary]', error, info.componentStack);

    if (this.state.isChunkError) {
      const reloadKey = 'sagrissa_chunk_reload_at';
      const lastReload = Number(sessionStorage.getItem(reloadKey) || '0');
      if (Date.now() - lastReload > 15000) {
        sessionStorage.setItem(reloadKey, String(Date.now()));
        window.location.reload();
      }
    }
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-6 text-center">
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-8 shadow-sm">
            <h1 className="text-lg font-extrabold text-ink">
              {this.state.isChunkError ? 'Actualización disponible' : 'Ocurrió un error inesperado'}
            </h1>
            <p className="mt-2 text-sm text-ink-muted">
              {this.state.isChunkError
                ? 'Se publicó una nueva versión de la aplicación. Recarga para continuar con los archivos actualizados.'
                : 'No fue posible mostrar esta vista en este momento. Intenta recargar la aplicación.'}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-6 w-full rounded-xl bg-brand px-4 py-3 text-sm font-bold text-white transition hover:opacity-95"
            >
              Recargar aplicación
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
