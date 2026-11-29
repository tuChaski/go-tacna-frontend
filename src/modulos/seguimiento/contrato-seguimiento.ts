/** DTO público de Node. lastSeen: epoch en milisegundos; speed: metros/segundo.
 * No se conserva el objeto recibido, sus muestras GPS ni campos de conductor. */
export interface PosicionSeguimiento {
  microId: number; rutaId: number; lat: number; lng: number; speed: number;
  status: 'moviendo' | 'detenido' | 'desconectado'; lastSeen: number;
}
export function objeto(valor: unknown): Record<string, unknown> | null {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? valor as Record<string, unknown> : null;
}
export function idValido(valor: unknown): valor is number { return typeof valor === 'number' && Number.isSafeInteger(valor) && valor > 0; }
export function fechaValida(valor: unknown, ahora: number): valor is number {
  // Se toleran 30 s de diferencia de reloj; fechas futuras mayores se rechazan.
  return idValido(valor) && valor <= 8640000000000000 && valor <= ahora + 30000;
}
export function validarPosicion(valor: unknown, rutaId: number, microId: number, ahora: number): PosicionSeguimiento | null {
  const p = objeto(valor);
  if (!p || !idValido(p.microId) || !idValido(p.rutaId) || p.rutaId !== rutaId || p.microId !== microId
    || typeof p.lat !== 'number' || !Number.isFinite(p.lat) || Math.abs(p.lat) > 90
    || typeof p.lng !== 'number' || !Number.isFinite(p.lng) || Math.abs(p.lng) > 180
    || typeof p.speed !== 'number' || !Number.isFinite(p.speed) || p.speed < 0
    || !fechaValida(p.lastSeen, ahora) || typeof p.status !== 'string' || !['moviendo', 'detenido', 'desconectado'].includes(p.status)) return null;
  return { microId: p.microId, rutaId: p.rutaId, lat: p.lat, lng: p.lng, speed: p.speed,
    status: p.status as PosicionSeguimiento['status'], lastSeen: p.lastSeen };
}

export type ConexionSeguimiento = 'inactivo' | 'conectando' | 'conectado' | 'recuperando' | 'sin-conexion' | 'sin-permiso' | 'configuracion';
export interface EstadoSeguimiento {
  conexion: ConexionSeguimiento; sincronizado: boolean; posicion: PosicionSeguimiento | null;
  ahora: number; aviso: string | null;
  finalizado?: boolean;
}
export type SenalSeguimiento = 'sin-posicion' | 'actualizada' | 'ultima' | 'sin-senal' | 'finalizado';
export function senalSeguimiento(estado: EstadoSeguimiento, caducidad: number): SenalSeguimiento {
  const p = estado.posicion;
  if (estado.finalizado) return 'finalizado';
  if (!p) return 'sin-posicion';
  if (p.status === 'detenido') return 'finalizado';
  if (p.status === 'desconectado') return 'sin-senal';
  return estado.conexion === 'conectado' && estado.sincronizado && estado.ahora - p.lastSeen <= caducidad
    ? 'actualizada' : 'ultima';
}
