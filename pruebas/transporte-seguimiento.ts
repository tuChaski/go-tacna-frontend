/** Transporte ficticio, exclusivo de /pruebas. No abre conexiones ni envía GPS.
 * Los eventos qa-* permiten verificar la aplicación real de React/MapLibre. */
import type { EmisorSeguimiento, Escucha, TransporteSeguimiento } from '../src/modulos/seguimiento/transporte-seguimiento';

function emisor() {
  const listeners = new Map<string, Set<Escucha>>();
  return {
    on(evento: string, fn: Escucha) { if (!listeners.has(evento)) listeners.set(evento, new Set()); listeners.get(evento)!.add(fn); },
    off(evento: string, fn: Escucha) { listeners.get(evento)?.delete(fn); },
    recibir(evento: string, dato?: unknown) { for (const fn of listeners.get(evento) ?? []) fn(dato); },
  };
}
let activos = 0, maximo = 0, creados = 0, salidas = 0, entradas = 0;
const informar = () => { document.documentElement.dataset.seguimiento = JSON.stringify({ activos, maximo, creados, salidas, entradas }); };
export function transporteSeguimientoFicticio(): TransporteSeguimiento {
  const eventos = emisor(), manager = emisor();
  const simular = new URLSearchParams(location.search).get('modo') === 'seguimiento';
  let ruta = 1, conectado = false, cerrado = false;
  let posicion: Record<string, unknown> = { microId: 101, rutaId: 1, lat: -18.0146, lng: -70.2536, speed: 6, status: 'moviendo', lastSeen: Date.now() };
  function evento(e: Event) {
    const { tipo, dato } = (e as CustomEvent<{ tipo: string; dato?: Record<string, unknown> }>).detail;
    if (tipo === 'disconnect') { conectado = false; eventos.recibir('disconnect', 'transport close'); }
    else if (tipo === 'connect') { conectado = true; eventos.recibir('connect'); }
    else if (tipo === 'micro:position') { posicion = { ...posicion, ...dato }; eventos.recibir(tipo, posicion); }
    else if (tipo === 'micro:stopped') { posicion = { ...posicion, status: 'detenido' }; eventos.recibir(tipo, { microId: posicion.microId }); }
    else if (tipo === 'micro:offline') { posicion = { ...posicion, status: 'desconectado' }; eventos.recibir(tipo, { microId: posicion.microId, lastSeen: posicion.lastSeen }); }
    else if (tipo === 'reconnect_failed') manager.recibir(tipo);
  }
  const canal: EmisorSeguimiento = manager;
  return { ...eventos, io: canal, get connected() { return conectado; },
    emit(nombre, id) {
      if (nombre === 'route:leave') { salidas++; informar(); return; }
      ruta = id; entradas++; informar();
      if (simular) queueMicrotask(() => { if (!cerrado) eventos.recibir('route:joined', { rutaId: ruta, micros: [posicion] }); });
    },
    connect() {
      creados++; activos++; maximo = Math.max(maximo, activos); informar();
      window.addEventListener('qa-seguimiento', evento);
      queueMicrotask(() => {
        if (cerrado) return;
        if (simular) { conectado = true; eventos.recibir('connect'); }
        else manager.recibir('reconnect_failed');
      });
    },
    disconnect() {
      if (cerrado) return;
      cerrado = true; conectado = false; activos--; informar();
      window.removeEventListener('qa-seguimiento', evento);
      eventos.recibir('disconnect', 'io client disconnect');
    },
  };
}
