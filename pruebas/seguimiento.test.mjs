import test from 'node:test';
import assert from 'node:assert/strict';
import { crearControladorSeguimiento } from '../src/modulos/seguimiento/controlador-seguimiento.ts';
import { configurarSeguimiento } from '../src/modulos/seguimiento/configuracion-seguimiento.ts';
import { validarPosicion, senalSeguimiento } from '../src/modulos/seguimiento/contrato-seguimiento.ts';
import { microConPosicion } from '../src/modulos/seguimiento/adaptador-mapa-seguimiento.ts';
import { cargarFlota } from '../src/modulos/seguimiento/catalogo-flota.ts';

const AHORA = Date.parse('2026-11-27T15:00:00Z');
const config = { url: 'http://localhost:8001', path: '/socket.io/', offlineAfterMs: 120000 };
const posicion = (cambio = {}) => ({ microId: 101, rutaId: 1, lat: -18.0146, lng: -70.2536, speed: 8.5, status: 'moviendo', lastSeen: AHORA, ...cambio });
class Emisor {
  listeners = new Map();
  on(evento, fn) { if (!this.listeners.has(evento)) this.listeners.set(evento, new Set()); this.listeners.get(evento).add(fn); }
  off(evento, fn) { this.listeners.get(evento)?.delete(fn); }
  recibir(evento, dato) { for (const fn of this.listeners.get(evento) ?? []) fn(dato); }
  cantidad() { return [...this.listeners.values()].reduce((n, s) => n + s.size, 0); }
}
class SocketControlado extends Emisor {
  io = new Emisor(); connected = false; enviados = []; inicios = 0; cierres = 0;
  emit(evento, dato) { this.enviados.push([evento, dato]); }
  connect() { this.inicios++; }
  disconnect() { this.cierres++; this.connected = false; this.recibir('disconnect', 'io client disconnect'); }
  conectar() { this.connected = true; this.recibir('connect'); }
}
function preparar(ruta = 1, micro = 101, configuracion = config) {
  let ahora = AHORA, siguiente = 0;
  const tareas = new Map(), sockets = [];
  const reloj = { ahora: () => ahora,
    esperar(fn, ms) { const id = ++siguiente; tareas.set(id, { fn, fecha: ahora + ms }); return id; },
    cancelar(id) { tareas.delete(id); } };
  const controlador = crearControladorSeguimiento(ruta, micro, configuracion, () => { const s = new SocketControlado(); sockets.push(s); return s; }, reloj);
  const soltar = controlador.suscribir(() => {});
  return { controlador, sockets, soltar, tareas, get socket() { return sockets.at(-1); },
    snapshot(micros = [posicion()]) { this.socket.recibir('route:joined', { rutaId: ruta, micros }); },
    avanzar(ms) { const fin = ahora + ms; while (true) { const entradas = [...tareas].filter(([, t]) => t.fecha <= fin).sort((a, b) => a[1].fecha - b[1].fecha); if (!entradas.length) break; const [id, t] = entradas[0]; ahora = t.fecha; tareas.delete(id); t.fn(); } ahora = fin; },
  };
}

test('configuración Vite usa gateway 8001; Docker con API relativa usa el mismo origen', () => {
  assert.deepEqual(configurarSeguimiento({}, 'http://127.0.0.1:5173'), config);
  assert.equal(configurarSeguimiento({ VITE_API_BASE_URL: '/api/v1' }, 'https://go.example').url, 'https://go.example');
  assert.equal(configurarSeguimiento({ VITE_WS_URL: 'https://rt.example', VITE_WS_PATH: '/canal/' }, 'https://go.example').path, '/canal/');
});
for (const url of ['ws://go.example', 'https://user:secreto@go.example', 'https://go.example/api', 'https://go.example?token=x', 'https://go.example#token']) {
  test('rechaza origen incompatible o con información en URL: ' + url.split('@').at(-1), () => assert.throws(() => configurarSeguimiento({ VITE_WS_URL: url }, 'https://go.example')));
}
test('rechaza contenido mixto, path incorrecto y umbral inválido', () => {
  assert.throws(() => configurarSeguimiento({ VITE_WS_URL: 'http://go.example' }, 'https://go.example'));
  for (const path of ['socket.io', '//socket.io', '/socket.io?jwt=x']) assert.throws(() => configurarSeguimiento({ VITE_WS_PATH: path }, 'http://localhost'));
  for (const ms of [0, -1, 'x', 1.5, 3600001]) assert.throws(() => configurarSeguimiento({ VITE_WS_OFFLINE_AFTER_MS: ms }, 'http://localhost'));
});
test('selecciona únicamente el DTO mínimo, conserva m/s y epoch ms', () => {
  assert.deepEqual(validarPosicion({ ...posicion(), speedSamples: [1], conductor: { dni: 'privado' } }, 1, 101, AHORA), posicion());
});
for (const cambio of [
  { microId: '101' }, { microId: 0 }, { rutaId: 2 }, { microId: 102 }, { lat: NaN }, { lat: Infinity },
  { lat: 91 }, { lng: -181 }, { lng: '0' }, { speed: -1 }, { speed: Infinity }, { speed: null },
  { status: 'disponible' }, { status: { toString: () => 'moviendo' } }, { lastSeen: '2026-11-27' },
  { lastSeen: 0 }, { lastSeen: AHORA + 30001 }, { lastSeen: 1.5 },
]) test('descarta DTO incompatible: ' + Object.keys(cambio).join(), () => assert.equal(validarPosicion(posicion(cambio), 1, 101, AHORA), null));

test('no abre socket hasta confirmar ruta y unidad; configuración inválida tiene estado propio', () => {
  for (const [ruta, micro] of [[null, null], [1, null], [0, 101], [1, -1]]) { const s = preparar(ruta, micro); assert.equal(s.sockets.length, 0); assert.equal(s.controlador.leer().conexion, 'inactivo'); s.soltar(); }
  const s = preparar(1, 101, null); assert.equal(s.controlador.leer().conexion, 'configuracion'); assert.equal(s.sockets.length, 0); s.soltar();
});
test('conexión establecida no significa recibir posiciones; lista vacía es válida', () => {
  const s = preparar(); assert.equal(s.controlador.leer().conexion, 'conectando'); s.socket.conectar();
  assert.equal(s.controlador.leer().sincronizado, false); assert.deepEqual(s.socket.enviados, [['route:join', 1]]);
  s.snapshot([]); assert.equal(s.controlador.leer().sincronizado, true); assert.equal(senalSeguimiento(s.controlador.leer(), 120000), 'sin-posicion'); s.soltar();
});
test('snapshot y actualizaciones mantienen una unidad, sin duplicados ni campos privados', () => {
  const s = preparar(); s.socket.conectar(); s.snapshot([posicion({ microId: 102 }), posicion(), posicion({ rutaId: 2, microId: 103 })]);
  assert.deepEqual(s.controlador.leer().posicion, posicion());
  s.avanzar(10); s.socket.recibir('micro:position', posicion({ lastSeen: AHORA + 10, lat: -18.02, dni: 'privado' }));
  assert.deepEqual(s.controlador.leer().posicion, posicion({ lastSeen: AHORA + 10, lat: -18.02 })); s.soltar();
});
test('descarta eventos incompletos, fuera de ruta/unidad, repetidos y fuera de orden', () => {
  const s = preparar(); s.socket.conectar(); s.snapshot(); const p = s.controlador.leer().posicion;
  for (const evento of [null, {}, posicion({ lat: NaN }), posicion({ rutaId: 2 }), posicion({ microId: 102 }), posicion({ lastSeen: AHORA - 1 }), posicion({ lat: 0 })]) s.socket.recibir('micro:position', evento);
  assert.equal(s.controlador.leer().posicion, p); s.soltar();
});
test('posiciones recibidas durante el snapshot se ordenan y no se pierden', () => {
  const s = preparar(); s.socket.conectar(); s.socket.recibir('micro:position', posicion({ lastSeen: AHORA + 1, lat: -18 })); s.snapshot();
  assert.equal(s.controlador.leer().posicion.lastSeen, AHORA + 1); s.soltar();
});
test('snapshot de otra ruta, no solicitado o ambiguo no incorpora ubicaciones', () => {
  const s = preparar(); s.socket.conectar(); s.socket.recibir('route:joined', { rutaId: 2, micros: [posicion()] }); assert.equal(s.controlador.leer().sincronizado, false);
  s.snapshot([posicion(), posicion()]); assert.equal(s.controlador.leer().posicion, null);
  s.snapshot(); assert.equal(s.controlador.leer().posicion, null); s.soltar();
});
test('120 segundos sin reporte convierte posición en última conocida aunque el socket esté conectado', () => {
  const s = preparar(); s.socket.conectar(); s.snapshot(); assert.equal(senalSeguimiento(s.controlador.leer(), 120000), 'actualizada');
  s.avanzar(121000); assert.equal(senalSeguimiento(s.controlador.leer(), 120000), 'ultima'); s.soltar();
});
test('offline solo afecta la fecha y la unidad confirmadas', () => {
  const s = preparar(); s.socket.conectar(); s.snapshot();
  for (const e of [{ microId: 102, lastSeen: AHORA }, { microId: 101, lastSeen: AHORA - 1 }, { microId: 101, lastSeen: AHORA + 1 }]) s.socket.recibir('micro:offline', e);
  assert.equal(s.controlador.leer().posicion.status, 'moviendo');
  s.socket.recibir('micro:offline', { microId: 101, lastSeen: AHORA }); assert.equal(senalSeguimiento(s.controlador.leer(), 120000), 'sin-senal');
  s.socket.recibir('micro:position', posicion({ lastSeen: AHORA + 1 })); assert.equal(s.controlador.leer().posicion.status, 'moviendo'); s.soltar();
});
test('stopped sin fecha solicita confirmación; un evento atrasado no finaliza un recorrido nuevo', () => {
  const s = preparar(); s.socket.conectar(); s.snapshot();
  s.socket.recibir('micro:stopped', { microId: 101 }); assert.equal(s.controlador.leer().sincronizado, false); assert.equal(s.controlador.leer().posicion.status, 'moviendo');
  s.snapshot([posicion({ lastSeen: AHORA + 1 })]); assert.equal(s.controlador.leer().posicion.status, 'moviendo');
  s.socket.recibir('micro:stopped', { microId: 101 }); s.snapshot([posicion({ lastSeen: AHORA + 1, status: 'detenido' })]);
  assert.equal(senalSeguimiento(s.controlador.leer(), 120000), 'finalizado');
  s.socket.recibir('micro:offline', { microId: 101, lastSeen: AHORA + 1 }); assert.equal(s.controlador.leer().posicion.status, 'detenido'); s.soltar();
});
test('no superpone solicitudes route:join al repetir stopped', () => {
  const s = preparar(); s.socket.conectar(); s.snapshot(); for (let n = 0; n < 5; n++) s.socket.recibir('micro:stopped', { microId: 101 });
  assert.equal(s.socket.enviados.length, 2); s.soltar();
});
test('contrato nuevo: stop se confirma con una lista que excluye la unidad finalizada', () => {
  const s = preparar(); s.socket.conectar(); s.snapshot(); s.socket.recibir('micro:stopped', { microId: 101 }); s.snapshot([]);
  assert.equal(senalSeguimiento(s.controlador.leer(), 120000), 'finalizado'); assert.equal(s.controlador.leer().posicion.status, 'detenido'); s.soltar();
});
test('finalización sin GPS no fabrica una posición', () => {
  const s = preparar(); s.socket.conectar(); s.snapshot([]); s.socket.recibir('micro:stopped', { microId: 101 }); s.snapshot([]);
  assert.equal(senalSeguimiento(s.controlador.leer(), 120000), 'finalizado'); assert.equal(s.controlador.leer().posicion, null); s.soltar();
});
test('snapshot repetido no mueve coordenadas ni recupera señal sin una fecha nueva', () => {
  const s = preparar(); s.socket.conectar(); s.snapshot();
  s.socket.recibir('micro:offline', { microId: 101, lastSeen: AHORA });
  s.socket.recibir('micro:stopped', { microId: 101 }); s.snapshot([posicion({ lat: 0 })]);
  assert.equal(s.controlador.leer().posicion.lat, -18.0146); assert.equal(s.controlador.leer().posicion.status, 'desconectado');
  s.socket.recibir('micro:stopped', { microId: 101 }); s.snapshot([posicion({ status: 'detenido' })]);
  assert.equal(s.controlador.leer().posicion.status, 'detenido'); s.soltar();
});
test('desconexión conserva última conocida; reconexión exige lista nueva sin mezclar datos', () => {
  const s = preparar(); s.socket.conectar(); s.snapshot(); s.socket.connected = false; s.socket.recibir('disconnect', 'transport close');
  assert.equal(s.controlador.leer().conexion, 'recuperando'); assert.equal(senalSeguimiento(s.controlador.leer(), 120000), 'ultima');
  s.socket.recibir('micro:position', posicion({ lastSeen: AHORA + 1 })); assert.equal(s.controlador.leer().posicion.lastSeen, AHORA);
  s.socket.conectar(); assert.equal(s.controlador.leer().posicion, null); s.snapshot([]); assert.equal(s.controlador.leer().posicion, null); s.soltar();
});
test('espera de snapshot se agota en 5 s, apaga transporte y todos los temporizadores', () => {
  const s = preparar(); s.socket.conectar(); s.avanzar(5000); assert.equal(s.controlador.leer().conexion, 'sin-conexion');
  assert.equal(s.socket.connected, false); assert.equal(s.tareas.size, 0); s.snapshot(); assert.equal(s.controlador.leer().posicion, null); s.soltar();
});
test('ausencia de servidor o denegación no mantiene una conexión en espera indefinida', () => {
  const s = preparar(); s.socket.recibir('connect_error', new Error('No disponible')); s.avanzar(45000);
  assert.equal(s.controlador.leer().conexion, 'sin-conexion'); assert.equal(s.tareas.size, 0); s.soltar();
});
test('reintentos agotados y cierre del servidor permiten reintento manual nuevo', () => {
  const s = preparar(); s.socket.io.recibir('reconnect_attempt'); assert.equal(s.controlador.leer().conexion, 'recuperando');
  s.socket.io.recibir('reconnect_failed'); assert.equal(s.controlador.leer().conexion, 'sin-conexion'); const anterior = s.socket;
  s.controlador.reintentar(); assert.equal(anterior.cantidad() + anterior.io.cantidad(), 0); assert.equal(s.sockets.length, 2);
  s.socket.conectar(); s.snapshot(); s.socket.connected = false; s.socket.recibir('disconnect', 'io server disconnect'); assert.equal(s.controlador.leer().conexion, 'sin-conexion'); s.soltar();
});
test('error del servicio no expone su contenido ni lo confunde con falta de ubicaciones', () => {
  const s = preparar(); s.socket.recibir('error', { message: 'privado token DNI' });
  assert.equal(s.controlador.leer().conexion, 'sin-conexion'); assert.ok(!JSON.stringify(s.controlador.leer()).includes('DNI')); s.soltar();
});
test('cambio de ruta/selección invalida también callbacks ya encolados y abandona sala', () => {
  const s = preparar(); s.socket.conectar(); s.snapshot(); const viejo = [...s.socket.listeners.get('micro:position')][0];
  s.soltar(); const estado = s.controlador.leer(); viejo(posicion({ lastSeen: AHORA + 1 }));
  assert.equal(s.controlador.leer(), estado); assert.deepEqual(s.socket.enviados.at(-1), ['route:leave', 1]); assert.equal(s.tareas.size, 0);
  assert.equal(s.socket.cantidad() + s.socket.io.cantidad(), 0);
});
test('StrictMode: suscribir/desuscribir repetidamente deja un solo socket activo', () => {
  const s = preparar(); s.soltar();
  for (let n = 0; n < 8; n++) { const limpiar = s.controlador.suscribir(() => {}); s.socket.conectar(); s.snapshot(); limpiar(); }
  assert.ok(s.sockets.every(socket => !socket.connected && socket.cantidad() + socket.io.cantidad() === 0)); assert.equal(s.tareas.size, 0);
});
test('varios observadores comparten el transporte hasta retirar el último', () => {
  const s = preparar(), segundo = s.controlador.suscribir(() => {}); assert.equal(s.sockets.length, 1); s.soltar(); assert.equal(s.socket.cierres, 0); segundo(); assert.equal(s.socket.cierres, 1);
});
test('adaptación al mapa no cambia estado REST ni asigna posiciones a otra identidad', () => {
  const micro = { id: 101, rutaId: 1, placa: 'FICTICIO', estado: 'disponible', posicion: null };
  const s = preparar(); s.socket.conectar(); s.snapshot(); const adaptado = microConPosicion(micro, s.controlador.leer());
  assert.equal(adaptado.estado, 'disponible'); assert.equal(adaptado.posicion.longitud, -70.2536); assert.equal(adaptado.posicion.fecha, new Date(AHORA).toISOString());
  assert.equal(microConPosicion({ ...micro, id: 102 }, s.controlador.leer()).posicion, null); assert.equal(micro.posicion, null); s.soltar();
});

const microFlota = (id, empresa_id = 7) => ({ id, empresa_id, placa: `FICTICIO-${id}`, estado: 'disponible', ruta: { nombre_ruta: 'Ruta ficticia' }, conductor_actual: { dni: 'privado' }, posiciones: [posicion()] });
const paginaFlota = (data, page = 1, last_page = 1, total = data.length) => ({ data, meta: { current_page: page, last_page, total } });
test('flota administrativa carga todas las páginas antes de paginar tarjetas y selecciona datos mínimos', async () => {
  const paginas = [], signal = new AbortController().signal;
  const unidades = await cargarFlota(7, signal, async (page, empresa, signalRecibida) => {
    paginas.push(page); assert.equal(empresa, 7); assert.equal(signalRecibida, signal);
    return paginaFlota([microFlota(page)], page, 3, 3);
  });
  assert.deepEqual(paginas, [1, 2, 3]); assert.equal(unidades.length, 3); assert.ok(!JSON.stringify(unidades).includes('privado')); assert.ok(!JSON.stringify(unidades).includes('posiciones'));
});
test('flota rechaza datos de empresa ajena en vez de anunciar aislamiento visual', async () => {
  await assert.rejects(cargarFlota(7, new AbortController().signal, async () => paginaFlota([microFlota(1, 8)])), /alcance/);
});
test('flota descarta respuesta tras cambiar empresa aunque el transporte ignore AbortSignal', async () => {
  const c = new AbortController(); await assert.rejects(cargarFlota(7, c.signal, async () => { c.abort(); return paginaFlota([microFlota(1)]); }), { name: 'AbortError' });
});
test('catálogo completo distingue vacío, duplicados, cambios de paginación y truncamiento', async () => {
  assert.deepEqual(await cargarFlota(7, new AbortController().signal, async () => paginaFlota([])), []);
  for (const leer of [async () => paginaFlota([microFlota(1), microFlota(1)]), async () => paginaFlota([], 2), async () => paginaFlota([microFlota(1)], 1, 1, 2), async page => paginaFlota([microFlota(page)], page, page === 1 ? 2 : 3, 3)]) {
    await assert.rejects(cargarFlota(7, new AbortController().signal, leer));
  }
});
