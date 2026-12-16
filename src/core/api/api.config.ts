/** Cliente HTTP de la PWA hacia la API REST de ASP.NET Core. */

import { syncService } from './sync.service';
import { trackEvent, trackException } from '../utils/appInsights';

const configuredApiUrl = (import.meta.env.VITE_API_URL || '/api').trim().replace(/\/+$/, '');
const API_BASE_URL = /\/api$/i.test(configuredApiUrl) ? configuredApiUrl : `${configuredApiUrl}/api`;
export const AUTH_EXPIRED_EVENT = 'sagrissa:auth-expired';

const DEFAULT_TIMEOUT_MS = 30000;

export interface ApiRequestOptions extends RequestInit {
  timeoutMs?: number;
}

function sanitizeEndpointForTelemetry(endpoint: string): string {
  const pathOnly = endpoint.split('?')[0] ?? endpoint;
  return pathOnly
    .replace(/(\/(?:pedidos|orders|clientes|customers|invoices|facturas|cobros|collections|approvals|productos))\/[^/]+/gi, '$1/:id');
}

function getAuthToken(): string | null {
  try {
    return localStorage.getItem('sagrissa_auth_token') || sessionStorage.getItem('sagrissa_auth_token');
  } catch {
    return null;
  }
}

function extractApiErrorMessage(responseData: unknown, status: number): string {
  if (responseData && typeof responseData === 'object') {
    const data = responseData as {
      message?: string;
      mensaje?: string;
      detail?: string;
      title?: string;
      errors?: string[] | Record<string, string[]>;
    };
    if (data.message) return data.message;
    if (data.mensaje) return data.mensaje;
    if (data.detail) return data.detail;
    if (Array.isArray(data.errors) && data.errors.length > 0) {
      return data.errors.join(' ');
    }
    if (data.errors && typeof data.errors === 'object') {
      const firstErr = Object.values(data.errors).flat().find(Boolean);
      if (firstErr) return firstErr;
    }
    if (data.title) return data.title;
  }

  if (status === 401) return 'Tu sesión expiró o las credenciales no son válidas.';
  if (status === 403) return 'No tienes permisos para realizar esta acción.';
  if (status === 404) return 'El recurso solicitado no fue encontrado.';
  if (status === 409) return 'Este registro ya fue procesado anteriormente (duplicado detectado).';
  if (status === 429) return 'Demasiadas solicitudes. Espera un momento antes de volver a intentar.';
  if (status >= 500) return 'Error interno en el servidor. Intenta de nuevo en unos momentos.';
  return `Error en la petición API (${status})`;
}

// Interceptor central: inyecta la sesión y correlaciona cada solicitud.
export async function fetchApi<T>(endpoint: string, options?: ApiRequestOptions): Promise<T> {
  const startedAt = performance.now();
  const { timeoutMs, ...requestInit } = options ?? {};
  const effectiveTimeoutMs = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;
  const token = getAuthToken();
  const requestId = crypto.randomUUID();
  const method = requestInit.method?.toUpperCase() || 'GET';
  const isFormData = typeof FormData !== 'undefined' && requestInit.body instanceof FormData;
  const rawHeaders = (requestInit.headers as Record<string, string>) ?? {};
  const isSyncReplay = rawHeaders['X-Sync-Replay'] === '1';
  const isOfflineWrite =
    !isSyncReplay &&
    /^\/(orders|pedidos|collections|cobros|productos)(?:\/|$)/i.test(endpoint) &&
    ['POST', 'PUT', 'PATCH'].includes(method);

  const headers: Record<string, string> = {
    'X-Correlation-Id': requestId,
    ...(token && { Authorization: `Bearer ${token}` }),
    ...(!isFormData && { 'Content-Type': 'application/json' }),
    ...rawHeaders,
  };
  delete headers['X-Sync-Replay'];

  // DETECCIÓN DE MODO OFFLINE EXPLÍCITO
  if (!navigator.onLine) {
    if (isOfflineWrite) {
      const task = await syncService.enqueueRequest(endpoint, requestInit);
      trackEvent(endpoint.startsWith('/productos') ? 'catalog.write.queued' : 'offline.operation.queued', {
        endpoint: sanitizeEndpointForTelemetry(endpoint),
        method,
      });
      return { _offlineQueued: true, syncTaskId: task.id, message: 'Guardado localmente, pendiente de sincronización' } as unknown as T;
    }

    throw new Error('Sin conexión de red para realizar esta consulta.');
  }

  const hasAbortSignal = Boolean(requestInit.signal);
  const controller = hasAbortSignal ? null : new AbortController();
  const timeoutId = controller ? window.setTimeout(() => controller.abort(), effectiveTimeoutMs) : undefined;

  try {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...requestInit,
      headers,
      signal: requestInit.signal ?? controller?.signal,
    });

    if (response.status === 401 && !endpoint.includes('/auth/login')) {
      window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
    }

    const contentType = response.headers.get('content-type') ?? '';
    const responseData: unknown = response.status === 204
      ? undefined
      : contentType.includes('application/json') || contentType.includes('application/problem+json')
        ? await response.json().catch(() => ({}))
        : await response.text().catch(() => '');

    if (!response.ok) {
      trackEvent('api.request.error', {
        endpoint: sanitizeEndpointForTelemetry(endpoint),
        status: response.status,
        durationMs: Math.round(performance.now() - startedAt),
      });
      const apiError = new Error(extractApiErrorMessage(responseData, response.status)) as Error & { status?: number };
      apiError.status = response.status;
      throw apiError;
    }

    trackEvent('api.request.completed', {
      endpoint: sanitizeEndpointForTelemetry(endpoint),
      status: response.status,
      durationMs: Math.round(performance.now() - startedAt),
    });

    // ASP.NET devuelve ApiResponse<T>; los servicios del frontend consumen T directamente.
    if (responseData && typeof responseData === 'object' && 'success' in responseData && 'data' in responseData) {
      return (responseData as { data: T }).data as T;
    }
    return responseData as T;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      const timeoutError = new Error('El servidor tardó demasiado en responder. Verifica tu conexión e intenta de nuevo.') as Error & { isTimeout?: boolean };
      timeoutError.isTimeout = true;
      throw timeoutError;
    }

    // Solo encolar offline cuando realmente se perdió conexión (no en fallos CORS/TLS estando online, ni durante replay de cola).
    if (isOfflineWrite && !navigator.onLine) {
      try {
        const task = await syncService.enqueueRequest(endpoint, requestInit);
        trackEvent('offline.operation.queued', {
          endpoint: sanitizeEndpointForTelemetry(endpoint),
          method,
          reason: 'network_failure',
        });
        return { _offlineQueued: true, syncTaskId: task.id, message: 'Guardado localmente tras interrupción de red' } as unknown as T;
      } catch (queueErr) {
        console.error('No fue posible encolar offline:', queueErr);
      }
    }

    trackException(error instanceof Error ? error : new Error('Error desconocido en API'));
    throw error;
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  }
}

export async function downloadApiFile(endpoint: string, filename: string): Promise<void> {
  if (!navigator.onLine) {
    throw new Error('Se requiere conexión a internet para descargar este archivo.');
  }

  const token = getAuthToken();
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'X-Correlation-Id': crypto.randomUUID(),
    },
  });

  if (response.status === 401 && !endpoint.includes('/auth/login')) {
    window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
  }

  if (!response.ok) {
    const contentType = response.headers.get('content-type') ?? '';
    const errData = contentType.includes('json') ? await response.json().catch(() => null) : null;
    throw new Error(extractApiErrorMessage(errData, response.status));
  }

  const blob = await response.blob();
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
