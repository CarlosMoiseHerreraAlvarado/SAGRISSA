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

initializeAppInsights();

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
