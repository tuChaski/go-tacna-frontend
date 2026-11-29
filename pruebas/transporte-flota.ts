import type { Escucha, TransporteSeguimiento } from '../src/modulos/seguimiento/transporte-seguimiento';
function emisor() {
  const listeners = new Map<string, Set<Escucha>>();
  return { on(e: string, fn: Escucha) { if (!listeners.has(e)) listeners.set(e, new Set()); listeners.get(e)!.add(fn); }, off(e: string, fn: Escucha) { listeners.get(e)?.delete(fn); }, recibir(e: string, dato?: unknown) { for (const fn of listeners.get(e) ?? []) fn(dato); } };
}
let activos = 0, maximo = 0, creados = 0;
const informar = () => { document.documentElement.dataset.flotas = JSON.stringify({ activos, maximo, creados }); };
export function transporteFlotaFicticio(): TransporteSeguimiento {
  const eventos = emisor(), manager = emisor();
  let conectado = false, cerrado = false;
  const micros = [1, 2].flatMap(empresa => Array.from({ length: 25 }, (_, i) => ({ microId: empresa * 100 + i + 1, rutaId: empresa, lat: -18.014 + i * .0003, lng: -70.253 + i * .0003, speed: 6, status: 'moviendo', lastSeen: Date.now() })));
  function evento(e: Event) { const { tipo, dato } = (e as CustomEvent<{ tipo: string; dato?: unknown }>).detail; if (tipo === 'disconnect') { conectado = false; eventos.recibir('disconnect', 'transport close'); } else if (tipo === 'connect') { conectado = true; eventos.recibir('connect'); eventos.recibir('fleet:joined', { empresaIds: [1, 2], micros }); } else eventos.recibir(tipo, dato); }
  return { ...eventos, io: manager, get connected() { return conectado; }, active: true, emit() {}, connect() {
    activos++; creados++; maximo = Math.max(maximo, activos); informar(); window.addEventListener('qa-flota', evento);
    queueMicrotask(() => { if (!cerrado) { conectado = true; eventos.recibir('connect'); eventos.recibir('fleet:joined', { empresaIds: [1, 2], micros }); } });
  }, disconnect() { if (cerrado) return; cerrado = true; conectado = false; activos--; informar(); window.removeEventListener('qa-flota', evento); } };
}
