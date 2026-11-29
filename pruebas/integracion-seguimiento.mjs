/** Integración AISLADA, con los handlers reales del checkout hermano de Node.
 * Servidor en 127.0.0.1 y puerto efímero; JWT y flota ficticios solo en memoria.
 * No arranca Docker, Laravel ni el proceso server.js; no accede a la BD.
 * No representa un reporte de la aplicación del conductor ni permisos de empresa.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { io as conectar } from 'socket.io-client';
import { crearTransporteSeguimiento } from '../src/modulos/seguimiento/transporte-seguimiento.ts';
import { crearControladorSeguimiento } from '../src/modulos/seguimiento/controlador-seguimiento.ts';
import { senalSeguimiento } from '../src/modulos/seguimiento/contrato-seguimiento.ts';

const raiz = resolve(process.env.GOTACNA_REALTIME ?? '../go-tacna-backend/realtime');
const requerir = createRequire(resolve(raiz, 'package.json'));
const express = requerir('express'), { Server } = requerir('socket.io'), jwt = requerir('jsonwebtoken');
process.env.JWT_SECRET = randomBytes(32).toString('hex');
const importar = archivo => import(pathToFileURL(resolve(raiz, 'src', archivo)).href);
const { passengerHandler } = await importar('handlers/passenger.js');
const { createAuthMiddleware } = await importar('middleware/auth.js');
const authMiddleware = createAuthMiddleware(async token => {
  const claims = jwt.verify(token, process.env.JWT_SECRET);
  return { micro_id: claims.micro_id, ruta_id: claims.ruta_id, empresa_id: 960001 };
});
const { default: gpsRouter } = await importar('handlers/gps.js');
const app = express(), servidor = createServer(app), io = new Server(servidor, { cors: { origin: 'http://127.0.0.1:5173' } });
app.use(express.json());
app.use('/tracking', authMiddleware, (req, _res, next) => { req.io = io; next(); }, gpsRouter);
io.on('connection', socket => passengerHandler(socket, io));
await new Promise((ok, no) => { servidor.once('error', no); servidor.listen(0, '127.0.0.1', ok); });
const url = 'http://127.0.0.1:' + servidor.address().port;
const configuracion = { url, path: '/socket.io/', offlineAfterMs: 120000 };
const controlador = crearControladorSeguimiento(960001, 960101, configuracion, crearTransporteSeguimiento);
const limpiar = controlador.suscribir(() => {}), comprobaciones = [];
async function esperar(condicion) {
  const limite = Date.now() + 10000;
  while (!condicion()) { if (Date.now() > limite) throw new Error('Timeout en integración aislada'); await new Promise(r => setTimeout(r, 10)); }
}
function comprobar(condicion, texto) { assert.ok(condicion, texto); comprobaciones.push(texto); console.log('OK · ' + texto); }
const token = jwt.sign({ sub: 'qa-driver', rol: 'conductor', micro_id: 960101, ruta_id: 960001 }, process.env.JWT_SECRET, { expiresIn: '2m' });
async function enviar(ruta, datos, credencial = token) {
  return fetch(url + ruta, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(credencial ? { Authorization: 'Bearer ' + credencial } : {}) }, body: JSON.stringify(datos), signal: AbortSignal.timeout(3000) });
}
try {
  await esperar(() => controlador.leer().sincronizado);
  comprobar(controlador.leer().posicion === null, 'Socket.IO real confirma snapshot vacío sin inventar posiciones');
  comprobar((await enviar('/tracking/position', { lat: -18, lng: -70, speed: 2 }, null)).status === 401, 'HTTP GPS sin token es rechazado por authMiddleware real');
  const pasajero = jwt.sign({ rol: 'pasajero', micro_id: 960101, ruta_id: 960001 }, process.env.JWT_SECRET, { expiresIn: '2m' });
  comprobar((await enviar('/tracking/position', { lat: -18, lng: -70, speed: 2 }, pasajero)).status === 403, 'HTTP GPS con rol pasajero es rechazado');
  comprobar((await enviar('/tracking/position', { lat: -95, lng: -70, speed: 2 })).status === 400, 'Handler real rechaza coordenadas fuera de rango');
  comprobar((await enviar('/tracking/position', { lat: -18.0146, lng: -70.2536, speed: 8.5 })).status === 202, 'POST GPS autorizado ficticio aceptado en servidor aislado');
  await esperar(() => controlador.leer().posicion?.speed === 8.5);
  comprobar(senalSeguimiento(controlador.leer(), 120000) === 'actualizada', 'Handler Node → evento Socket.IO → estado web actualizado');
  comprobar(!JSON.stringify(controlador.leer()).includes('speedSamples'), 'DTO mínimo real no incorpora muestras internas');
  const anterior = controlador.leer().posicion.lastSeen;
  await esperar(() => Date.now() > anterior);
  await enviar('/tracking/position', { lat: -18.013, lng: -70.252, speed: 9 });
  await esperar(() => controlador.leer().posicion?.lastSeen > anterior);
  comprobar(controlador.leer().posicion.lat === -18.013, 'Segundo GPS mueve la misma unidad con fecha nueva');
  // Forzar cierre de transporte permite al Manager reconectar automáticamente,
  // conservando la sala únicamente después de un route:join nuevo.
  const socketServidor = [...io.sockets.sockets.values()][0];
  socketServidor.conn.close();
  await esperar(() => controlador.leer().conexion === 'recuperando');
  comprobar(senalSeguimiento(controlador.leer(), 120000) === 'ultima', 'Pérdida real de transporte degrada la frescura de la posición');
  await esperar(() => controlador.leer().conexion === 'conectado' && controlador.leer().sincronizado);
  comprobar(controlador.leer().posicion.lat === -18.013, 'Reconexión real obtiene snapshot actualizado de Node');
  comprobar((await enviar('/tracking/stop', {})).status === 200, 'Finalización HTTP aislada aceptada');
  await esperar(() => controlador.leer().posicion?.status === 'detenido');
  comprobar(senalSeguimiento(controlador.leer(), 120000) === 'finalizado', 'micro:stopped se confirma mediante route:joined real');
  const mal = conectar(url, { path: '/ruta-inexistente/', timeout: 300, reconnection: false, forceNew: true });
  try { await new Promise((ok, no) => { mal.once('connect_error', ok); mal.once('connect', () => no(new Error('Path incorrecto no debe conectar'))); }); comprobar(!mal.connected, 'Path Socket.IO incorrecto produce error real de conexión'); }
  finally { mal.disconnect(); }
  limpiar(); await esperar(() => io.sockets.sockets.size === 0);
  comprobar(true, 'Desmontaje cierra socket real y abandona la sala');
  console.log('TOTAL: ' + comprobaciones.length + ' comprobaciones de integración aislada. GPS ficticio; circuito del conductor pendiente.');
} finally {
  limpiar(); await new Promise(resolve => io.close(resolve));
  if (servidor.listening) await new Promise(resolve => servidor.close(resolve));
}
