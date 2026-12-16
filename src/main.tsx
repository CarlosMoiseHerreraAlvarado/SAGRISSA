import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/latin-800.css';
import '@fontsource/montserrat/latin-400.css';
import '@fontsource/montserrat/latin-500.css';
import '@fontsource/montserrat/latin-600.css';
import '@fontsource/montserrat/latin-700.css';
import '@fontsource/montserrat/latin-800.css';
import '@fontsource/montserrat/latin-900.css';
import './index.css';
import App from './App';
import { AuthProvider } from './core/context/AuthContext';
import { ThemeProvider } from './core/context/ThemeContext';
import { ErrorBoundary } from './core/ui/ErrorBoundary';
import { initializeAppInsights } from './core/utils/appInsights';
import { initPwaInstallListener } from './core/utils/pwaInstall';

initializeAppInsights();
initPwaInstallListener();

// Recuperación segura ante actualización de chunks lazy tras un nuevo despliegue PWA.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  const reloadKey = 'sagrissa_preload_reload_at';
  const lastReload = Number(sessionStorage.getItem(reloadKey) || '0');
  if (Date.now() - lastReload > 15000) {
    sessionStorage.setItem(reloadKey, String(Date.now()));
    window.location.reload();
  }
});

// Actualización automática silenciosa de PWA: recarga al detectar nuevo Service Worker,
// esperando si el usuario está llenando un formulario activo de pedido o cobro.
if ('serviceWorker' in navigator) {
  let hadController = Boolean(navigator.serviceWorker.controller);
  let pendingSwReload = false;
  let waitTimer: number | undefined;

  const isEditingFormRoute = () =>
    /^\/app\/(?:pedidos|cobros)\/nuevo(?:\/|$)/i.test(window.location.pathname);

  const tryApplySwReload = () => {
    if (!pendingSwReload || isEditingFormRoute()) return;
    const reloadKey = 'sagrissa_sw_reload_at';
    const lastReload = Number(sessionStorage.getItem(reloadKey) || '0');
    if (Date.now() - lastReload <= 15000) return;

    pendingSwReload = false;
    if (waitTimer !== undefined) {
      window.clearInterval(waitTimer);
      waitTimer = undefined;
    }
    sessionStorage.setItem(reloadKey, String(Date.now()));
    window.location.reload();
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    pendingSwReload = true;
    tryApplySwReload();
    if (pendingSwReload && waitTimer === undefined) {
      waitTimer = window.setInterval(tryApplySwReload, 2000);
    }
  });

  const checkSwUpdate = () => {
    if (!navigator.onLine) return;
    void navigator.serviceWorker
      .getRegistration()
      .then(reg => reg?.update().catch(() => {}))
      .catch(() => {});
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkSwUpdate();
      tryApplySwReload();
    }
  });

  window.addEventListener('popstate', tryApplySwReload);
  window.setInterval(checkSwUpdate, 15 * 60 * 1000);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <AuthProvider>
        <ThemeProvider>
          <App />
        </ThemeProvider>
      </AuthProvider>
    </ErrorBoundary>
  </StrictMode>,
);
