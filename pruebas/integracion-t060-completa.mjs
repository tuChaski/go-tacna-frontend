/** Laravel + PostgreSQL/PostGIS + gateway + Node + navegador reales, aislados.
 * Todos los contenedores llevan un propietario único. El código backend y sus
 * dependencias se montan de solo lectura; storage/cache/BD son temporales.
 * No utiliza LIVE_COMPOSE ni credenciales, registros o volúmenes de datos reales.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { io as socketIo } from 'socket.io-client';

const propietario = 'gotacna-t060-qa-' + randomBytes(4).toString('hex');
const raiz = resolve(process.env.GOTACNA_BACKEND ?? '../go-tacna-backend');
const salida = resolve('pruebas/resultados-web', propietario);
await mkdir(salida, { recursive: true });
const secreto = randomBytes(32).toString('hex'), claveDb = randomBytes(24).toString('hex');
const pass = 'Solo-QA-T060-aislado', contenedores = [], navegadores = [], sockets = [], resultados = [];
let vite, redCreada = false, correcto = false;
const limpiarSecretos = texto => [secreto, claveDb].reduce((t, s) => t.replaceAll(s, '[oculto]'), String(texto));
const pausa = ms => new Promise(r => setTimeout(r, ms));
async function docker(args) {
  return new Promise((ok, no) => {
    const hijo = spawn('docker', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    hijo.stdout.on('data', d => { stdout += d; }); hijo.stderr.on('data', d => { stderr += d; });
    hijo.on('error', () => no(new Error('No se pudo ejecutar Docker.')));
    hijo.on('exit', codigo => codigo === 0 ? ok(stdout.trim()) : no(new Error('Docker ' + args[0] + ': ' + limpiarSecretos(stderr || stdout).slice(-2000))));
  });
}
async function esperar(fn, mensaje, ms = 30000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { try { const valor = await fn(); if (valor) return valor; } catch { /* Servicio iniciando. */ } await pausa(150); }
  throw new Error(mensaje);
}
function comprobar(condicion, nombre) { assert.ok(condicion, nombre); resultados.push(nombre); console.log('OK · ' + nombre); }
const envArgs = entorno => Object.entries(entorno).flatMap(([k, v]) => ['--env', k + '=' + v]);
const bind = (origen, destino) => ['--mount', 'type=bind,source=' + origen + ',target=' + destino + ',readonly'];
const nombre = rol => propietario + '-' + rol;
async function crear(rol, imagen, args, comando = []) {
  const id = await docker(['run', '-d', '--name', nombre(rol), '--label', 'gotacna.qa.owner=' + propietario, '--network', propietario, ...args, imagen, ...comando]);
  contenedores.push(id); console.log('Iniciado servicio QA: ' + rol); return id;
}
async function puerto(rol, interno) {
  const d = JSON.parse(await docker(['inspect', nombre(rol)]))[0];
  return Number(d.NetworkSettings.Ports[interno + '/tcp'][0].HostPort);
}
async function puertoLibre() {
  const s = createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r));
  const p = s.address().port; await new Promise(r => s.close(r)); return p;
}
const temporalesPhp = ['--tmpfs', '/var/www/html/storage:rw', '--tmpfs', '/var/www/html/bootstrap/cache:rw'];
const prepararPhp = 'mkdir -p storage/framework/cache/data storage/framework/sessions storage/framework/views storage/logs bootstrap/cache && ';
const servidorPhp = 'cd public && exec php -S 0.0.0.0:8000 /var/www/html/vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php';
const entornoPhp = {
  APP_ENV: 'testing', APP_DEBUG: 'false', APP_KEY: 'base64:' + randomBytes(32).toString('base64'),
  JWT_SECRET: secreto, JWT_TTL: '10', CACHE_STORE: 'file', SESSION_DRIVER: 'file',
  QUEUE_CONNECTION: 'sync', MAIL_MAILER: 'array', LOG_CHANNEL: 'stderr',
  DB_URL: '', DATABASE_URL: '', SEED_DEMO_DATA: 'false',
};
try {
  // Se reutilizan únicamente las dependencias instaladas, montadas de solo
  // lectura. No se usa el volumen postgres_data ni la red del proyecto local.
  const montajes = JSON.parse(await docker(['inspect', 'gotacna-local-backend-1', 'gotacna-local-gateway-1', 'gotacna-local-websocket-1']));
  const dependencia = (indice, ruta) => {
    const m = montajes[indice].Mounts.find(m => m.Destination === ruta && m.Type === 'volume');
    assert.ok(m?.Name, 'Falta el volumen de dependencias de ' + ruta); return ['--mount', 'type=volume,source=' + m.Name + ',target=' + ruta + ',readonly'];
  };
  await docker(['network', 'create', '--label', 'gotacna.qa.owner=' + propietario, propietario]); redCreada = true;
  const puertoVite = await puertoLibre(), origen = 'http://127.0.0.1:' + puertoVite;
  await crear('postgres', 'postgis/postgis:16-3.4-alpine', [
    ...envArgs({ POSTGRES_USER: 'qa_t060', POSTGRES_PASSWORD: claveDb, POSTGRES_DB: 'gotacna_t060_qa' }), '--tmpfs', '/var/lib/postgresql/data:rw',
  ]);
  // El servidor provisional de initdb acepta sockets Unix antes de terminar
  // PostGIS. Esperar TCP evita arrancar migraciones durante esa fase temporal.
  await esperar(async () => (await docker(['exec', nombre('postgres'), 'pg_isready', '-h', '127.0.0.1', '-U', 'qa_t060', '-d', 'gotacna_t060_qa'])).includes('accepting'), 'PostgreSQL QA no inició.');
  await crear('core', 'gotacna-php:local', [
    ...bind(join(raiz, 'gotacna-backend-core'), '/var/www/html'), ...bind(resolve('pruebas'), '/qa'), ...dependencia(0, '/var/www/html/vendor'), ...temporalesPhp,
    ...envArgs({ ...entornoPhp, DB_CONNECTION: 'pgsql', DB_HOST: nombre('postgres'), DB_PORT: '5432', DB_DATABASE: 'gotacna_t060_qa', DB_USERNAME: 'qa_t060', DB_PASSWORD: claveDb,
      REALTIME_INTERNAL_URL: 'http://' + nombre('node') + ':3001', CORS_ALLOWED_ORIGINS: origen }),
    '--entrypoint', 'sh',
  ], ['-c', prepararPhp + 'php /qa/fixtures-t060.php > /tmp/fixtures-t060.json && ' + servidorPhp]);
  // Salud de core se consulta desde su propio contenedor: no se publica en host.
  try { await esperar(async () => (await docker(['exec', nombre('core'), 'curl', '-fsS', 'http://127.0.0.1:8000/up'])).length > 0, 'Laravel QA no inició.', 60000); }
  catch (e) { console.error(limpiarSecretos(await docker(['logs', '--tail=20', nombre('core')]))); throw e; }
  const datos = JSON.parse(await docker(['exec', nombre('core'), 'cat', '/tmp/fixtures-t060.json']));
  const [empresaA, empresaB] = datos;
  await crear('node', 'gotacna-local-websocket', [
    ...bind(join(raiz, 'realtime'), '/app'), ...dependencia(2, '/app/node_modules'),
    ...envArgs({ PORT: '3001', JWT_SECRET: secreto, CORE_API_URL: 'http://' + nombre('core') + ':8000', CORS_ORIGIN: origen, ADMIN_RECHECK_MS: '500', NODE_PATH: '/app/node_modules' }),
    '--entrypoint', 'node',
  ], ['/app/src/server.js']);
  await esperar(async () => (await docker(['exec', nombre('node'), 'node', '-e', 'fetch("http://127.0.0.1:3001/health").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'])) === '', 'Node QA no inició.');
  await crear('gateway', 'gotacna-php:local', [
    ...bind(join(raiz, 'gotacna-api-gateway'), '/var/www/html'), ...dependencia(1, '/var/www/html/vendor'), ...temporalesPhp,
    ...envArgs({ ...entornoPhp, APP_KEY: 'base64:' + randomBytes(32).toString('base64'), DB_CONNECTION: 'sqlite', DB_DATABASE: ':memory:', CORE_API_URL: 'http://' + nombre('core') + ':8000', CORS_ALLOWED_ORIGINS: origen }),
    '--entrypoint', 'sh',
  ], ['-c', prepararPhp + servidorPhp]);
  await esperar(async () => (await docker(['exec', nombre('gateway'), 'curl', '-fsS', 'http://127.0.0.1:8000/up'])).length > 0, 'Gateway QA no inició.');
  const configNginx = join(salida, 'nginx.conf');
  await writeFile(configNginx, 'server { listen 80; location /api/ { proxy_pass http://' + nombre('gateway') + ':8000; proxy_set_header Host $http_host; proxy_read_timeout 60s; } location /socket.io/ { proxy_pass http://' + nombre('node') + ':3001; proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; proxy_read_timeout 60s; } }');
  await crear('proxy', 'nginx:1.27-alpine', [...bind(configNginx, '/etc/nginx/conf.d/default.conf'), '-p', '127.0.0.1::80']);
  const base = 'http://127.0.0.1:' + await puerto('proxy', 80);
  async function api(ruta, token, method = 'GET', body) {
    const r = await fetch(base + '/api/v1' + ruta, { method, headers: { Accept: 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000) });
    const data = await r.json(); return { status: r.status, data };
  }
  const login = async correo => { const r = await api('/auth/login', null, 'POST', { correo, password: pass }); assert.equal(r.status, 200, 'Login QA rechazado'); return r.data.data.token; };
  let adminA = await login('qa-admin1@example.invalid'); const adminB = await login('qa-admin2@example.invalid');
  const general = await login('qa-general@example.invalid');
  const driverA = await login('qa-driver1-1@example.invalid'), driver13 = await login('qa-driver1-13@example.invalid');
  comprobar((await api('/admin/tiempo-real/acceso', adminA)).data.data.empresa_ids.includes(empresaA.id), 'Laravel autoriza la empresa propia');
  comprobar(!(await api('/admin/tiempo-real/acceso', adminB)).data.data.empresa_ids.includes(empresaA.id), 'Laravel excluye la empresa ajena');
  const sinToken = socketIo(base + '/admin', { reconnection: false, timeout: 3000 }); sockets.push(sinToken);
  await new Promise((ok, no) => { sinToken.once('connect_error', ok); sinToken.once('connect', () => no(new Error('El namespace no debe aceptar invitados'))); });
  comprobar(!sinToken.connected, 'Socket.IO real rechaza administrador sin JWT');
  const otro = socketIo(base + '/admin', { auth: { token: adminB }, reconnection: false }); sockets.push(otro);
  const snapshotB = await new Promise(ok => otro.once('fleet:joined', ok));
  comprobar(!snapshotB.empresaIds.includes(empresaA.id), 'Snapshot administrativo real no incluye empresas ajenas');
  let eventosAEnB = 0; otro.on('micro:position', p => { if (empresaA.micros.includes(p.microId)) eventosAEnB++; });

  process.env.GOTACNA_WEB = origen;
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(puertoVite), '--strictPort'], { windowsHide: true, env: { ...process.env, GOTACNA_QA_CACHE: join(salida, 'vite-cache') }, stdio: ['ignore', 'ignore', 'ignore'] });
  await esperar(async () => (await fetch(origen, { signal: AbortSignal.timeout(1000) })).ok, 'Vite QA no inició.', 30000);
  const { iniciar } = await import('./comprobacion-web.mjs');
  const publico = await iniciar(), admin = await iniciar(); navegadores.push(publico, admin);
  const puertoApi = new URL(base).port;
  await publico.abrir('/pruebas/escena-t060-integrada.html?servidor=' + puertoApi + '&ruta=' + empresaA.rutaId, '.cp-tarjeta-micro');
  await publico.evaluar('document.querySelector(".cp-tarjeta-micro").click()');
  await publico.esperar('document.querySelector(".sg-conectado")?.textContent.includes("Datos de la ruta recibidos")');
  // Cada navegador tiene un perfil temporal propio. El JWT se obtiene del login
  // real y AuthProvider vuelve a verificarlo con /auth/me antes de mostrar datos.
  await admin.abrir('/pruebas/escena-t060-integrada.html?servidor=' + puertoApi + '&pantalla=empresa');
  await admin.evaluar('localStorage.setItem("token",' + JSON.stringify(adminA) + ');true');
  await admin.abrir('/pruebas/escena-t060-integrada.html?servidor=' + puertoApi + '&pantalla=empresa', '.sg-lista-flota');
  await admin.esperar('document.querySelector(".sg-conectado")?.textContent.includes("Datos de la flota recibidos")');
  comprobar(await admin.evaluar('document.querySelectorAll(".sg-lista-flota li").length===12'), 'Monitor real pagina 12 tarjetas de una flota de 13 unidades');
  const lienzo = await admin.evaluar('window.mapaQA=document.querySelector(".maplibregl-canvas");Boolean(window.mapaQA)');
  comprobar(lienzo, 'Monitor autenticado monta el mapa real de T058');
  for (const driver of [driverA, driver13]) comprobar((await api('/conductor/iniciar', driver, 'POST')).status === 200, 'Conductor QA autorizado inicia su recorrido');
  comprobar((await api('/tracking/position', driverA, 'POST', { lat: -18.014, lng: -70.253, speed: 8 })).status === 202, 'Laravel guarda y transmite el primer GPS autorizado de QA');
  comprobar((await api('/tracking/position', driver13, 'POST', { lat: -18.012, lng: -70.251, speed: 7 })).status === 202, 'Laravel transmite una unidad que está fuera de la página visible');
  await publico.esperar('document.querySelectorAll(".sg-senal-actualizada").length===2');
  await admin.esperar('document.querySelectorAll(".cp-marcador").length===2');
  comprobar(await admin.evaluar('document.querySelector(".maplibregl-canvas")===window.mapaQA'), 'Circuito Laravel → Node → web actualiza marcadores sin recrear mapa');
  comprobar(eventosAEnB === 0, 'El administrador de otra empresa no recibe los eventos GPS');
  const detalle = await api('/micros/' + empresaA.micros[0]);
  comprobar(detalle.data.data.ultima_posicion.latitud === -18.014 && !Object.hasOwn(detalle.data.data, 'conductor_actual') && !Object.hasOwn(detalle.data.data, 'posiciones'), 'PostgreSQL persiste GPS y el recurso público excluye identidad e historial');
  await admin.evaluar('document.querySelector(".cp-zoom button").click()');
  for (const ancho of [320, 390, 768, 1440]) {
    await admin.dimensiones(ancho, 900);
    comprobar(await admin.evaluar('document.documentElement.scrollWidth<=innerWidth'), 'Monitor integrado sin desbordamiento a ' + ancho);
    await admin.evaluar('document.querySelector(".sg-empresa").scrollIntoView({behavior:"instant"})'); await admin.captura('t060-integrado-empresa-' + ancho);
  }
  await docker(['restart', nombre('node')]);
  await admin.esperar('document.querySelector(".sg-conectado")?.textContent.includes("Datos de la flota recibidos") && document.querySelectorAll(".cp-marcador").length===2', 30000);
  comprobar(true, 'Reinicio aislado de Node recupera GPS de PostgreSQL y resincroniza la flota');
  const renovado = await api('/auth/refresh', adminA, 'POST'); assert.equal(renovado.status, 200); adminA = renovado.data.data.token;
  await admin.evaluar('localStorage.setItem("token",' + JSON.stringify(adminA) + ');window.dispatchEvent(new Event("sesion-renovada"));true');
  await admin.esperar('document.querySelector(".sg-conectado")?.textContent.includes("Datos de la flota recibidos") && document.querySelectorAll(".cp-marcador").length===2');
  comprobar(true, 'Rotación real del JWT reconstruye la suscripción con la sesión nueva');
  comprobar((await api('/conductor/finalizar', driverA, 'POST')).status === 200, 'Laravel confirma la finalización del recorrido QA');
  await publico.esperar('document.querySelectorAll(".sg-senal-finalizado").length===2');
  await admin.esperar('Boolean(document.querySelector(".sg-senal-finalizado"))');
  comprobar(true, 'Finalización real sincroniza consulta pública y monitor protegido');
  comprobar((await api('/usuarios/' + empresaA.adminId + '/estado', general, 'PATCH', { activo: false })).status === 200, 'Se desactiva solo la cuenta ficticia del stack QA');
  await admin.esperar('Boolean(document.querySelector(".sg-sin-permiso")) && !document.querySelector(".cp-marcador") && !document.querySelector(".sg-lista-flota")');
  comprobar(true, 'Revocación en Laravel retira posiciones y datos del monitor real');
  correcto = true;
} catch (error) {
  console.error(limpiarSecretos(error.message)); process.exitCode = 1;
  for (let i = 0; i < navegadores.length; i++) await navegadores[i].captura('t060-integrado-fallo-' + i).catch(() => {});
} finally {
  for (const socket of sockets) socket.disconnect();
  for (const navegador of navegadores) await navegador.cerrar().catch(() => {});
  if (vite) vite.kill();
  // Solo recursos con el propietario único de esta ejecución. Nunca se para el
  // proyecto gotacna-local ni se eliminan sus volúmenes o registros existentes.
  for (const id of contenedores.reverse()) {
    try {
      const d = JSON.parse(await docker(['inspect', id]))[0];
      assert.equal(d.Config.Labels['gotacna.qa.owner'], propietario);
      await docker(['rm', '-f', id]);
    } catch (error) { console.error(limpiarSecretos(error.message)); process.exitCode = 1; }
  }
  if (redCreada) {
    const d = JSON.parse(await docker(['network', 'inspect', propietario]))[0]; assert.equal(d.Labels['gotacna.qa.owner'], propietario);
    await docker(['network', 'rm', propietario]);
  }
  await writeFile('pruebas/resultados-web/informe-t060-completo.json', JSON.stringify({ correcto: correcto && !process.exitCode, tipo: 'Stack real aislado; GPS y cuentas ficticios; sin dispositivo GPS ni personas reales', resultados }, null, 2));
  console.log('TOTAL: ' + resultados.length + ' comprobaciones del circuito aislado; recursos QA retirados.');
}
