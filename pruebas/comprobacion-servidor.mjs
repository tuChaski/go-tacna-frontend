/** Comprueba el build Docker local con navegador y servicios reales.
 * Solo catálogo y suscripción pública; no transmite GPS ni modifica registros.
 * Una conexión/snapshot correcto no demuestra el circuito real del conductor. */
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
process.env.GOTACNA_WEB ??= 'http://localhost:8001';
// El lanzador lee la URL al importarse; se fija antes del import dinámico.
const { iniciar } = await import('./comprobacion-web.mjs');
const navegador = await iniciar();
try {
  await navegador.abrir('/mapa', '.cp-tarjeta-ruta');
  const rutas = await navegador.evaluar('[...document.querySelectorAll(".cp-tarjeta-ruta")].map(b=>b.id)');
  let unidadDisponible = false;
  for (const id of rutas) {
    await navegador.evaluar('document.getElementById(' + JSON.stringify(id) + ').click()');
    await navegador.esperar('Boolean(document.querySelector(".cp-unidades .cp-lista-micros,.cp-unidades .cp-vacio,.cp-unidades .cp-error"))');
    unidadDisponible = await navegador.evaluar('Boolean(document.querySelector(".cp-tarjeta-micro"))');
    if (unidadDisponible) break;
  }
  assert.ok(unidadDisponible, 'No hay una unidad activa en las rutas de esta página para comprobar su suscripción.');
  await navegador.evaluar('document.querySelector(".cp-tarjeta-micro").click()');
  await navegador.esperar('Boolean(document.querySelector(".cp-ficha-micro dl"))');
  await navegador.esperar('document.querySelector(".sg-conectado")?.textContent.includes("Datos de la ruta recibidos")', 20000);
  const resultado = await navegador.evaluar('({origen:location.origin,conexion:document.querySelector(".sg-conexion strong").textContent,snapshotConfirmado:document.querySelector(".sg-conectado").textContent.includes("Datos de la ruta recibidos"),marcadores:document.querySelectorAll(".cp-marcador").length,detalleDisponible:Boolean(document.querySelector(".cp-ficha-micro dl")),senal:document.querySelector(".cp-ficha-micro .sg-senal > span")?.textContent})');
  // Los POST de polling Socket.IO son mensajes del protocolo, no escrituras
  // sobre la API. Aquí se verifica que no hubo POST/PUT/PATCH/DELETE de negocio.
  assert.equal(navegador.escrituras.filter(p => p.ruta.startsWith('/api/')).length, 0);
  await navegador.evaluar('document.querySelector(".sg-conexion").scrollIntoView({behavior:"instant"})');
  await navegador.captura('t060-servidor-real');
  await navegador.evaluar('document.querySelector(".cp-ficha-micro .cp-boton-icono").click()');
  await navegador.esperar('Boolean(document.querySelector(".sg-inactivo"))');
  const informe = { ...resultado, cierreSeleccion: 'suscripción retirada', escriturasApi: 0, gpsRealVerificado: false };
  console.log(JSON.stringify(informe, null, 2));
  await writeFile('pruebas/resultados-web/servidor-real-t060.json', JSON.stringify(informe, null, 2));
} finally { await navegador.cerrar(); }
