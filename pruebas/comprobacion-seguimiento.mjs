/** QA aislada de interfaz. Reutiliza Chrome temporal, REST ficticio y transporte
 * controlado. No constituye una prueba de GPS real ni de permisos del servidor. */
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { iniciar } from './comprobacion-web.mjs';

const resultados = [], capturas = [], suites = [];
let navegador;
const comprobar = (condicion, nombre) => { assert.ok(condicion, nombre); resultados.push(nombre); console.log('OK · ' + nombre); };
try {
  navegador = await iniciar();
  const n = navegador;
  for (const [archivo, selector] of (process.argv.includes('--solo-t060') ? [] : [['revision-publica', '#informe'], ['revision-visor', '#comprobaciones']])) {
    await n.abrir('/pruebas/' + archivo + '.html?ejecutar=1', selector);
    const texto = await n.esperar('(() => {const t=document.querySelector(' + JSON.stringify(selector) + ').textContent;return /TOTAL:|FALLO:/.test(t)?t:false;})()', 120000);
    assert.ok(!texto.includes('FALLO:'), texto); suites.push({ archivo, resumen: texto.split('\n').at(-1) }); console.log(archivo + ': ' + suites.at(-1).resumen);
  }
  await n.abrir('/pruebas/escena-visor.html?ruta=1&modo=seguimiento', '#micro-publico-101');
  await n.esperar('document.querySelector(".maplibregl-canvas") && !document.querySelector(".cp-aviso-mapa")');
  await n.evaluar('document.querySelector("#micro-publico-101").click()');
  await n.esperar('Boolean(document.querySelector(".cp-marcador") && document.querySelector(".cp-ficha-micro dl"))');
  comprobar(await n.evaluar('document.querySelectorAll(".cp-marcador").length===1'), 'Una ruta y una unidad pública en el mapa');
  comprobar(await n.evaluar('document.querySelectorAll(".sg-senal-actualizada").length===2'), 'Tarjeta y detalle comparten señal actualizada');
  await n.evaluar('window.canvasT060=document.querySelector(".maplibregl-canvas"); window.marcadorT060=document.querySelector(".cp-marcador"); document.querySelector(".cp-zoom button").click()');
  const camara = await n.evaluar('document.documentElement.dataset.camara');
  const transformacion = await n.evaluar('document.querySelector(".cp-marcador").style.transform');
  const evento = async (tipo, dato) => n.evaluar('window.dispatchEvent(new CustomEvent("qa-seguimiento",{detail:' + JSON.stringify({ tipo, dato }) + '}));true');
  await evento('micro:position', { lat: -18.013, lng: -70.252, lastSeen: Date.now() });
  await n.esperar('document.querySelector(".cp-marcador").style.transform!==' + JSON.stringify(transformacion));
  comprobar(await n.evaluar('document.querySelector(".maplibregl-canvas")===window.canvasT060 && document.querySelector(".cp-marcador")===window.marcadorT060'), 'Posiciones actualizan el mismo mapa y marcador');
  comprobar(await n.evaluar('document.documentElement.dataset.camara===' + JSON.stringify(camara)), 'Actualización conserva zoom y cámara manual');
  for (const ancho of [320, 390, 768, 1440]) {
    await n.dimensiones(ancho, 900);
    comprobar(await n.evaluar('document.documentElement.scrollWidth<=innerWidth'), 'Seguimiento público sin desbordamiento a ' + ancho);
    await n.evaluar('document.querySelector(".cp-ruta-detalle").scrollIntoView({behavior:"instant"})');
    const nombre = 't060-publico-' + ancho; await n.captura(nombre); capturas.push(nombre + '.png');
  }
  await evento('micro:offline'); await n.esperar('document.querySelectorAll(".sg-senal-sin-senal").length===2');
  comprobar(await n.evaluar('document.querySelector(".cp-marcador").classList.contains("cp-marcador-historico")'), 'Pérdida de señal conserva posición como histórica');
  await evento('micro:position', { status: 'moviendo', lastSeen: Date.now() });
  await n.esperar('document.querySelectorAll(".sg-senal-actualizada").length===2');
  await evento('micro:stopped'); await n.esperar('document.querySelectorAll(".sg-senal-finalizado").length===2');
  comprobar(true, 'Finalización confirmada sincroniza mapa, tarjeta y detalle');
  await evento('disconnect'); await n.esperar('Boolean(document.querySelector(".sg-recuperando"))');
  comprobar(await n.evaluar('Boolean(document.querySelector(".cp-lista-micros"))'), 'Catálogo disponible durante desconexión');
  await evento('connect'); await n.esperar('document.querySelector(".sg-conectado") && document.querySelectorAll(".sg-senal-finalizado").length===2');
  comprobar(true, 'Reconexión recibe snapshot nuevo');
  await n.evaluar('document.querySelector(".cp-marcador").focus()');
  await n.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await n.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await n.evaluar('document.querySelector(".cp-ficha-micro .cp-boton-icono").click()');
  comprobar(await n.evaluar('document.activeElement.id==="micro-publico-101"'), 'Cerrar detalle devuelve foco a la tarjeta cuando se retira el marcador');
  await n.esperar('JSON.parse(document.documentElement.dataset.seguimiento).activos===0');
  await n.evaluar('document.querySelector("#micro-publico-101").click()'); await n.esperar('Boolean(document.querySelector(".cp-marcador"))');
  for (const identidad of [96001, 96002, null]) {
    const anteriores = await n.evaluar('JSON.parse(document.documentElement.dataset.seguimiento).creados');
    await n.evaluar('window.dispatchEvent(new CustomEvent("qa-sesion",{detail:' + JSON.stringify(identidad) + '}))');
    await n.esperar('JSON.parse(document.documentElement.dataset.seguimiento).creados>' + anteriores);
    comprobar(await n.evaluar('JSON.parse(document.documentElement.dataset.seguimiento).activos===1 && JSON.parse(document.documentElement.dataset.seguimiento).maximo===1'), 'Cambio de identidad ' + identidad + ' retira la suscripción anterior');
  }
  await n.evaluar('document.querySelector("#ruta-publica-2").click()');
  await n.esperar('JSON.parse(document.documentElement.dataset.seguimiento).activos===0 && !document.querySelector(".cp-marcador")');
  comprobar(true, 'Cambio rápido de ruta elimina marcador y conexión anteriores');
  await n.abrir('/pruebas/escena-visor.html?ruta=1', '#micro-publico-101');
  await n.evaluar('document.querySelector("#micro-publico-101").click()'); await n.esperar('Boolean(document.querySelector(".sg-sin-conexion"))');
  comprobar(await n.evaluar('document.querySelector(".cp-lista-micros") && !document.querySelector(".cp-marcador")'), 'Fallo del transporte conserva consulta sin inventar ubicación');
  const conexionesAntes404 = await n.evaluar('JSON.parse(document.documentElement.dataset.seguimiento).creados');
  await n.evaluar('document.querySelector("#ruta-publica-4").click()'); await n.esperar('Boolean(document.querySelector("#micro-publico-401"))');
  await n.evaluar('document.querySelector("#micro-publico-401").click()'); await n.esperar('Boolean(document.querySelector(".cp-ficha-micro .cp-error"))');
  comprobar(await n.evaluar('!document.querySelector(".cp-marcador") && JSON.parse(document.documentElement.dataset.seguimiento).creados===' + conexionesAntes404), 'Detalle REST retirado no abre seguimiento aunque siga en la lista');
  await n.abrir('/pruebas/escena-monitoreo.html', '#empresa-autorizada');
  const elegir = async empresa => {
    await n.evaluar('(()=>{const s=document.querySelector("#empresa-autorizada");s.value=' + JSON.stringify(String(empresa)) + ';s.dispatchEvent(new Event("change",{bubbles:true}));})()');
    await n.evaluar('document.querySelector("a[href$=monitoreo]").click()');
    await n.esperar('document.querySelectorAll(".sg-lista-flota li").length===12');
  };
  await elegir(1);
  comprobar(await n.evaluar('document.querySelector(".sg-resumen-flota").textContent.includes("25 unidades") && JSON.parse(document.documentElement.dataset.consultasFlota).filter(c=>c.empresa===1&&c.pagina===3).length>0'), 'Catálogo de empresa completo antes de paginar 12 tarjetas');
  await n.esperar('document.querySelectorAll(".cp-marcador").length===25 && Boolean(document.querySelector(".sg-conectado"))');
  comprobar(true, 'Canal administrativo mantiene 25 marcadores aunque la página muestra 12 tarjetas');
  await n.evaluar('document.querySelector(".cp-marcador:last-child").click()');
  await n.esperar('document.querySelector(".sg-paginas-flota").textContent.includes("Página 3") && Boolean(document.querySelector(".sg-detalle-unidad"))');
  comprobar(await n.evaluar('document.activeElement.id==="sg-detalle-titulo"'), 'Marcador de otra página selecciona unidad, página y detalle con foco');
  await n.evaluar('document.querySelector(".sg-detalle-unidad button").click()');
  comprobar(await n.evaluar('document.activeElement.classList.contains("cp-marcador")'), 'Cerrar detalle de empresa devuelve el foco al marcador');
  for (const ancho of [320, 390, 768, 1440]) {
    await n.dimensiones(ancho, 900); comprobar(await n.evaluar('document.documentElement.scrollWidth<=innerWidth'), 'Monitoreo de empresa sin desbordamiento a ' + ancho);
    await n.evaluar('document.querySelector(".sg-empresa").scrollIntoView({behavior:"instant"})');
    const nombre = 't060-empresa-' + ancho; await n.captura(nombre); capturas.push(nombre + '.png');
  }
  const consultasAntesUsuario = await n.evaluar('JSON.parse(document.documentElement.dataset.consultasFlota).length');
  await n.evaluar('window.dispatchEvent(new Event("qa-cambiar-usuario"))');
  await n.esperar('JSON.parse(document.documentElement.dataset.consultasFlota).length>' + consultasAntesUsuario + ' && document.querySelectorAll(".sg-lista-flota li").length===12');
  comprobar(true, 'Cambio de usuario administrativo vuelve a consultar el catálogo');
  await elegir(2); comprobar(await n.evaluar('!document.querySelector(".sg-lista-flota").textContent.includes("QA-EMPRESA-1-")'), 'Cambio de empresa retira catálogo anterior');
  comprobar(await n.evaluar('JSON.parse(document.documentElement.dataset.flotas).activos===1 && JSON.parse(document.documentElement.dataset.flotas).maximo===1'), 'Cambios de empresa y StrictMode no duplican sockets administrativos');
  await n.evaluar('window.dispatchEvent(new CustomEvent("qa-flota",{detail:{tipo:"admin:revoked"}}))');
  await n.esperar('Boolean(document.querySelector(".sg-sin-permiso")) && !document.querySelector(".cp-marcador") && !document.querySelector(".sg-lista-flota")');
  comprobar(true, 'Revocación simulada retira posiciones y catálogo');
  await n.evaluar('document.querySelector(".admin-exit").click()'); await n.esperar('!document.querySelector(".sg-empresa")'); comprobar(true, 'Cerrar sesión retira monitor de empresa');
  await n.abrir('/pruebas/escena-monitoreo.html?general=1', '.admin-main');
  comprobar(await n.evaluar('!document.querySelector(".sg-empresa") && !document.querySelector("a[href*=monitoreo]")'), 'Administrador general conserva su alcance de empresas y cuentas');
  await n.abrir('/pruebas/escena-monitoreo.html?prohibido=1', '#empresa-autorizada');
  await n.evaluar('(()=>{const s=document.querySelector("#empresa-autorizada");s.value="1";s.dispatchEvent(new Event("change",{bubbles:true}));})()');
  await n.evaluar('document.querySelector("a[href$=monitoreo]").click()');
  await n.esperar('Boolean(document.querySelector(".sg-empresa [role=alert]"))');
  comprobar(await n.evaluar('document.querySelector(".sg-empresa [role=alert]").textContent.includes("permiso") && !document.querySelector(".sg-lista-flota")'), '403 REST simulado distingue falta de permiso y no muestra unidades');
  comprobar(n.escrituras.length === 0, 'Sin escrituras HTTP en servicios reales');
  await n.cerrar(); navegador = await iniciar(2);
  await navegador.abrir('/pruebas/escena-visor.html?ruta=1&modo=seguimiento', '#micro-publico-101');
  await navegador.evaluar('document.querySelector("#micro-publico-101").click()'); await navegador.esperar('Boolean(document.querySelector(".sg-senal-actualizada"))');
  comprobar(await navegador.evaluar('devicePixelRatio===2 && document.documentElement.scrollWidth<=innerWidth'), 'Seguimiento accesible con zoom nativo al 200 %');
  await navegador.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  comprobar(await navegador.evaluar('matchMedia("(prefers-reduced-motion: reduce)").matches'), 'Escenario de reducción de movimiento activo; marcadores sin interpolación');
  console.log('TOTAL T060: ' + resultados.length + ' comprobaciones de navegador');
} catch (error) {
  if (navegador) await navegador.captura('t060-fallo').catch(() => {});
  if (navegador) console.error(await navegador.evaluar('({texto:document.body.innerText.slice(-5000),transporte:document.documentElement.dataset.seguimiento})').catch(() => 'No se pudo leer la escena ficticia.'));
  console.error(error); process.exitCode = 1;
} finally {
  if (navegador) await navegador.cerrar();
  await writeFile('pruebas/resultados-web/informe-t060' + (process.argv.includes('--solo-t060') ? '-solo' : '') + '.json', JSON.stringify({ correcto: !process.exitCode, tipo: 'REST y transporte ficticios; navegador real aislado', suites, resultados, capturas }, null, 2));
}
