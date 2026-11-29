import test from 'node:test';
import assert from 'node:assert/strict';
import { crearControladorFlota } from '../src/modulos/seguimiento/controlador-flota.ts';
import { senalSeguimiento } from '../src/modulos/seguimiento/contrato-seguimiento.ts';

const ahora = Date.parse('2026-11-28T12:00:00Z');
const config = { url: 'http://localhost:8001', path: '/socket.io/', offlineAfterMs: 120000 };
const micros = Array.from({ length: 25 }, (_, i) => ({ id: i + 1, placa: 'QA-' + i, ruta: 'QA', rutaId: i % 2 ? 8 : 7, estado: 'en_recorrido', ultimaPosicion: null }));
const p = (microId = 1, cambios = {}) => ({ microId, rutaId: microId % 2 ? 7 : 8, lat: -18, lng: -70, speed: 8, status: 'moviendo', lastSeen: ahora, ...cambios });
class Emisor {
  listeners = new Map();
  on(e, fn) { if (!this.listeners.has(e)) this.listeners.set(e, new Set()); this.listeners.get(e).add(fn); }
  off(e, fn) { this.listeners.get(e)?.delete(fn); }
  recibir(e, dato) { for (const fn of this.listeners.get(e) ?? []) fn(dato); }
  cantidad() { return [...this.listeners.values()].reduce((n, f) => n + f.size, 0); }
}
class Socket extends Emisor {
  io = new Emisor(); active = true; connected = false; cerrados = 0; enviados = [];
  connect() {}
  conectar() { this.connected = true; this.recibir('connect'); }
  disconnect() { this.connected = false; this.cerrados++; this.recibir('disconnect', 'io client disconnect'); }
  emit(...args) { this.enviados.push(args); }
}
async function preparar(opciones = {}) {
  let fecha = ahora, secuencia = 0;
  const tareas = new Map(), sockets = [], credenciales = [];
  const reloj = { ahora: () => fecha, esperar(fn, ms) { const id = ++secuencia; tareas.set(id, { fn, fecha: fecha + ms }); return id; }, cancelar(id) { tareas.delete(id); } };
  const controlador = crearControladorFlota(11, opciones.micros === undefined ? micros : opciones.micros, config,
    opciones.leerSesion ?? (async () => 'token-ficticio'), (c, sesion) => { assert.equal(c, config); credenciales.push(sesion); const s = new Socket(); sockets.push(s); return s; }, reloj);
  const soltar = controlador.suscribir(() => {});
  await Promise.resolve();
  return { controlador, soltar, sockets, credenciales, tareas, get socket() { return sockets.at(-1); },
    snapshot(datos = micros.map(m => p(m.id)), empresas = [11]) { this.socket.recibir('fleet:joined', { empresaIds: empresas, micros: datos }); },
    avanzar(ms) { const fin = fecha + ms; while (true) { const primera = [...tareas].filter(([, t]) => t.fecha <= fin).sort((a, b) => a[1].fecha - b[1].fecha)[0]; if (!primera) break; const [id, t] = primera; fecha = t.fecha; tareas.delete(id); t.fn(); } fecha = fin; },
  };
}

test('flota espera catálogo completo; un catálogo vacío no se confunde con falta de acceso', async () => {
  const s = await preparar({ micros: null }); assert.equal(s.sockets.length, 0); s.soltar();
  const vacio = await preparar({ micros: [] }); vacio.socket.conectar(); vacio.snapshot([]); assert.equal(vacio.controlador.leer().sincronizado, true); vacio.soltar();
});
test('envía token solo al transporte administrativo y no inventa fleet:join', async () => {
  const s = await preparar(); assert.deepEqual(s.credenciales, [{ token: 'token-ficticio' }]); s.socket.conectar(); s.snapshot();
  assert.deepEqual(s.socket.enviados, []); assert.equal(Object.keys(s.controlador.leer().posiciones).length, 25); assert.ok(s.controlador.leer().posiciones[25]); s.soltar();
});
test('rechaza snapshot con empresa no autorizada y borra las posiciones', async () => {
  const s = await preparar(); s.socket.conectar(); s.snapshot(); s.snapshot([p()], [22]);
  assert.equal(s.controlador.leer().conexion, 'sin-permiso'); assert.deepEqual(s.controlador.leer().posiciones, {}); assert.equal(s.socket.connected, false); s.soltar();
});
test('valida ruta e identidad REST; no incorpora unidades ajenas, duplicadas o datos privados', async () => {
  const s = await preparar(); s.socket.conectar(); s.snapshot([p(1), p(1), p(2, { dni: 'privado' }), p(3, { rutaId: 88 }), p(99), p(4, { lat: NaN })]);
  assert.deepEqual(Object.keys(s.controlador.leer().posiciones), ['2']); assert.ok(!JSON.stringify(s.controlador.leer()).includes('privado')); s.soltar();
});
test('posición válida actualiza solo su unidad y descarta repetidas y antiguas', async () => {
  const s = await preparar(); s.socket.conectar(); s.snapshot(); const anterior = s.controlador.leer().posiciones[2];
  s.socket.recibir('micro:position', p(1, { lastSeen: ahora + 1, lat: -18.01 }));
  s.socket.recibir('micro:position', p(1, { lat: 0 })); s.socket.recibir('micro:position', p(1, { lastSeen: ahora - 1 }));
  assert.equal(s.controlador.leer().posiciones[1].lat, -18.01); assert.equal(s.controlador.leer().posiciones[2], anterior); s.soltar();
});
test('almacena la última posición llegada durante la confirmación de flota', async () => {
  const s = await preparar(); s.socket.conectar(); s.socket.recibir('micro:position', p(25, { lastSeen: ahora + 2 })); s.snapshot();
  assert.equal(s.controlador.leer().posiciones[25].lastSeen, ahora + 2); s.soltar();
});
test('offline solo aplica a la última fecha confirmada; stop funciona sin haber recibido GPS', async () => {
  const s = await preparar(); s.socket.conectar(); s.snapshot([p(1)]);
  s.socket.recibir('micro:offline', { microId: 1, lastSeen: ahora - 1 }); assert.equal(s.controlador.leer().posiciones[1].status, 'moviendo');
  s.socket.recibir('micro:offline', { microId: 1, lastSeen: ahora }); assert.equal(s.controlador.leer().posiciones[1].status, 'desconectado');
  s.socket.recibir('micro:stopped', { microId: 2 }); assert.ok(s.controlador.leer().finalizados.has(2)); assert.equal(s.controlador.leer().posiciones[2], undefined);
  s.socket.recibir('micro:stopped', { microId: 1 }); assert.equal(s.controlador.leer().posiciones[1].status, 'detenido'); s.soltar();
});
test('nuevo reporte posterior a una finalización habilita el recorrido siguiente', async () => {
  const s = await preparar(); s.socket.conectar(); s.snapshot(); s.socket.recibir('micro:stopped', { microId: 1 });
  s.socket.recibir('micro:position', p(1, { lastSeen: ahora + 1 })); assert.ok(!s.controlador.leer().finalizados.has(1)); assert.equal(s.controlador.leer().posiciones[1].status, 'moviendo'); s.soltar();
});
test('reconexión retira la sesión anterior y exige nuevo snapshot, sin mezclar posiciones', async () => {
  const s = await preparar(); s.socket.conectar(); s.snapshot(); s.socket.connected = false; s.socket.recibir('disconnect', 'transport close');
  assert.equal(s.controlador.leer().conexion, 'recuperando'); s.snapshot([p(2, { lastSeen: ahora + 1 })]); assert.equal(s.controlador.leer().sincronizado, false);
  s.socket.conectar(); assert.deepEqual(s.controlador.leer().posiciones, {}); s.snapshot([]); assert.deepEqual(s.controlador.leer().posiciones, {}); s.soltar();
});
test('revocación borra flota y finalizaciones; callbacks de conexión retirada no las restauran', async () => {
  const s = await preparar(); s.socket.conectar(); s.snapshot(); const viejo = [...s.socket.listeners.get('micro:position')][0];
  s.socket.recibir('admin:revoked', { message: 'mensaje que no se reproduce' }); viejo(p(1, { lastSeen: ahora + 1 }));
  assert.equal(s.controlador.leer().conexion, 'sin-permiso'); assert.deepEqual(s.controlador.leer().posiciones, {}); assert.equal(s.tareas.size, 0); s.soltar();
});
test('caducidad local no confunde socket conectado con GPS reciente', async () => {
  const s = await preparar(); s.socket.conectar(); s.snapshot(); s.avanzar(121000);
  const e = s.controlador.leer(); assert.equal(senalSeguimiento({ ...e, posicion: e.posiciones[1] }, 120000), 'ultima'); s.soltar();
});
test('timeout de snapshot y reintentos agotados apagan todos los temporizadores', async () => {
  const s = await preparar(); s.socket.conectar(); s.avanzar(5000); assert.equal(s.controlador.leer().conexion, 'sin-conexion'); assert.equal(s.tareas.size, 0); s.soltar();
});
test('un JWT rechazado no genera un bucle de reconexión ni mantiene posiciones REST', async () => {
  const s = await preparar({ micros: [{ ...micros[0], ultimaPosicion: p() }] }); s.socket.active = false; s.socket.recibir('connect_error', new Error('rechazado'));
  assert.equal(s.controlador.leer().conexion, 'sin-permiso'); assert.deepEqual(s.controlador.leer().posiciones, {}); assert.equal(s.tareas.size, 0); s.soltar();
});
test('cambio de usuario durante renovación cancela el montaje antes de abrir socket', async () => {
  let resolver; const s = await preparar({ leerSesion: () => new Promise(r => { resolver = r; }) }); s.soltar(); resolver('sesion-antigua'); await Promise.resolve();
  assert.equal(s.sockets.length, 0); assert.equal(s.tareas.size, 0);
});
test('StrictMode y reintento manual retiran listeners del socket y Manager anteriores', async () => {
  const s = await preparar(); const viejo = s.socket; s.soltar();
  const limpiar = s.controlador.suscribir(() => {}); await Promise.resolve(); assert.equal(viejo.cantidad() + viejo.io.cantidad(), 0);
  s.controlador.reintentar(); await Promise.resolve(); limpiar(); assert.ok(s.sockets.every(c => c.cantidad() + c.io.cantidad() === 0)); assert.equal(s.tareas.size, 0);
});
