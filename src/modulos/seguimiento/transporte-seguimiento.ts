import { io } from 'socket.io-client';
import type { ConfiguracionSeguimiento } from './configuracion-seguimiento.ts';

export type Escucha = (dato?: unknown) => void;
export interface EmisorSeguimiento { on(evento: string, escucha: Escucha): void; off(evento: string, escucha: Escucha): void }
export interface TransporteSeguimiento extends EmisorSeguimiento {
  io: EmisorSeguimiento; connected: boolean; active?: boolean;
  emit(evento: 'route:join' | 'route:leave', rutaId: number): void;
  connect(): void; disconnect(): void;
}
export type FabricaSeguimiento = (configuracion: ConfiguracionSeguimiento, sesion?: { token: string }) => TransporteSeguimiento;
/** Un Manager por suscripción: no comparte salas con otra selección ni sesión.
 * El canal público no recibe credenciales; /admin utiliza auth.token. */
export const crearTransporteSeguimiento: FabricaSeguimiento = (configuracion, sesion) => {
  const socket = io(configuracion.url + (sesion ? '/admin' : ''), {
    path: configuracion.path, autoConnect: false, forceNew: true, multiplex: false,
    withCredentials: false, reconnectionAttempts: 3, timeout: 8000,
    reconnectionDelay: 1000, reconnectionDelayMax: 4000, randomizationFactor: 0.5,
    // Solo el namespace protegido recibe el JWT, mediante auth y nunca en URL.
    ...(sesion ? { auth: { token: sesion.token } } : {}),
  });
  return {
    get connected() { return socket.connected; },
    get active() { return socket.active; },
    on(evento, escucha) { socket.on(evento, escucha); }, off(evento, escucha) { socket.off(evento, escucha); },
    emit(evento, rutaId) { socket.emit(evento, rutaId); },
    connect() { socket.connect(); }, disconnect() { socket.disconnect(); },
    io: {
      on(evento, escucha) { socket.io.on(evento as 'reconnect_attempt' | 'reconnect_failed', escucha); },
      off(evento, escucha) { socket.io.off(evento as 'reconnect_attempt' | 'reconnect_failed', escucha); },
    },
  };
};
