export interface ConfiguracionSeguimiento { url: string; path: string; offlineAfterMs: number }
export function configurarSeguimiento(entorno: Record<string, unknown>, origen: string): ConfiguracionSeguimiento {
  const api = new URL(String(entorno.VITE_API_BASE_URL || 'http://localhost:8001/api/v1'), origen);
  const url = new URL(String(entorno.VITE_WS_URL || api.origin), origen);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('VITE_WS_URL debe contener solo el origen HTTP o HTTPS del gateway.');
  }
  if (new URL(origen).protocol === 'https:' && url.protocol !== 'https:') throw new Error('El seguimiento requiere HTTPS en esta página.');
  const path = String(entorno.VITE_WS_PATH || '/socket.io/');
  if (!/^\/[a-zA-Z0-9/_.-]+\/?$/.test(path) || path.includes('//') || path.includes('..') || path.length > 160) throw new Error('VITE_WS_PATH no es válido.');
  const offlineAfterMs = entorno.VITE_WS_OFFLINE_AFTER_MS === undefined ? 120000 : Number(entorno.VITE_WS_OFFLINE_AFTER_MS);
  if (!Number.isSafeInteger(offlineAfterMs) || offlineAfterMs < 1000 || offlineAfterMs > 3600000) throw new Error('VITE_WS_OFFLINE_AFTER_MS no es válido.');
  return { url: url.origin, path, offlineAfterMs };
}
