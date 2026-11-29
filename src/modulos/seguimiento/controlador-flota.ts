import type { ConfiguracionSeguimiento } from './configuracion-seguimiento.ts';
import { idValido, objeto, validarPosicion } from './contrato-seguimiento.ts';
import type { ConexionSeguimiento, PosicionSeguimiento } from './contrato-seguimiento.ts';
import type { MicroFlota } from './catalogo-flota.ts';
import type { RelojSeguimiento } from './controlador-seguimiento.ts';
import type { EmisorSeguimiento, Escucha, FabricaSeguimiento, TransporteSeguimiento } from './transporte-seguimiento.ts';

export interface EstadoFlota {
  conexion: ConexionSeguimiento; sincronizado: boolean; ahora: number; aviso: string | null;
  posiciones: Readonly<Record<number, PosicionSeguimiento>>;
  finalizados: ReadonlySet<number>;
}
const relojReal: RelojSeguimiento = { ahora: () => Date.now(), esperar: (fn, ms) => setTimeout(fn, ms), cancelar: id => clearTimeout(id) };

/** El namespace /admin autoriza en Laravel y une las empresas de la sesión.
 * El DTO no incluye empresa: el catálogo REST completo confirma la pertenencia
 * y ruta de cada unidad que esta vista puede presentar. Nunca se usa una página
 * de tarjetas como catálogo de seguimiento ni se suscribe al canal público. */
export function crearControladorFlota(empresaId: number, micros: MicroFlota[] | null,
  configuracion: ConfiguracionSeguimiento | null, leerSesion: () => Promise<string | null>,
  fabrica: FabricaSeguimiento, reloj = relojReal) {
  let estado: EstadoFlota = { conexion: 'inactivo', sincronizado: false, posiciones: {}, finalizados: new Set(), ahora: reloj.ahora(), aviso: null };
  const oyentes = new Set<() => void>(), catalogo = new Map((micros ?? []).map(m => [m.id, m]));
  let liberar: (() => void) | null = null;
  function publicar(cambio: Partial<EstadoFlota>) {
    estado = { ...estado, ...cambio, ahora: reloj.ahora() }; for (const fn of oyentes) fn();
  }
  function iniciar() {
    if (!idValido(empresaId) || !micros) return;
    if (!configuracion) { publicar({ conexion: 'configuracion', aviso: 'Revisa la configuración del seguimiento.' }); return; }
    let activo = true, cerrado = false, cliente: TransporteSeguimiento | null = null;
    let limite: ReturnType<typeof setTimeout> | undefined, espera: ReturnType<typeof setTimeout> | undefined, tic: ReturnType<typeof setTimeout> | undefined;
    const listeners: { emisor: EmisorSeguimiento; evento: string; fn: Escucha }[] = [];
    const pendientes = new Map<number, PosicionSeguimiento>();
    const detenidosPendientes = new Set<number>();
    const vigente = () => activo && !cerrado;
    const cancelar = (id: ReturnType<typeof setTimeout> | undefined) => { if (id !== undefined) reloj.cancelar(id); };
    function fallar(aviso: string, permiso = false) {
      cerrado = true; cancelar(limite); cancelar(espera); cancelar(tic);
      publicar({ conexion: permiso ? 'sin-permiso' : 'sin-conexion', sincronizado: false, aviso,
        ...(permiso ? { posiciones: {}, finalizados: new Set<number>() } : {}) });
      cliente?.disconnect();
    }
    function limitar() { cancelar(limite); limite = reloj.esperar(() => { if (vigente()) fallar('Se agotó el tiempo de conexión. Puedes reintentar.'); }, 45000); }
    function escuchar(emisor: EmisorSeguimiento, evento: string, fn: Escucha) {
      const protegida: Escucha = dato => { if (vigente()) fn(dato); };
      emisor.on(evento, protegida); listeners.push({ emisor, evento, fn: protegida });
    }
    function posicionValida(dato: unknown) {
      const p = objeto(dato), m = p && idValido(p.microId) ? catalogo.get(p.microId) : null;
      return m?.rutaId ? validarPosicion(dato, m.rutaId, m.id, reloj.ahora()) : null;
    }
    const iniciales = Object.fromEntries(micros.filter(m => m.ultimaPosicion).map(m => [m.id, m.ultimaPosicion!]));
    publicar({ conexion: 'conectando', posiciones: iniciales, finalizados: new Set(), sincronizado: false, aviso: null });
    limitar();
    liberar = () => {
      activo = false; cancelar(limite); cancelar(espera); cancelar(tic);
      for (const l of listeners) l.emisor.off(l.evento, l.fn);
      cliente?.disconnect(); liberar = null;
    };
    void leerSesion().then(token => {
      if (!vigente()) return;
      if (!token) { fallar('Inicia sesión para consultar el seguimiento de empresa.', true); return; }
      cliente = fabrica(configuracion, { token });
      const socket = cliente;
      escuchar(socket, 'connect', () => {
        cancelar(limite); cancelar(espera); pendientes.clear(); detenidosPendientes.clear();
        publicar({ conexion: 'conectado', sincronizado: false, posiciones: {}, finalizados: new Set(), aviso: null });
        // fleet:joined se envía automáticamente. No existe fleet:join: no se
        // inventa otro mensaje ni se mezcla el snapshot de una conexión anterior.
        espera = reloj.esperar(() => { if (vigente()) fallar('El servidor no confirmó la flota. Puedes reintentar.'); }, 5000);
      });
      escuchar(socket, 'fleet:joined', dato => {
        const lista = objeto(dato);
        if (!socket.connected || estado.conexion !== 'conectado' || !lista || !Array.isArray(lista.empresaIds) || !lista.empresaIds.every(idValido) || !Array.isArray(lista.micros)) return;
        if (!lista.empresaIds.includes(empresaId)) { fallar('Esta empresa ya no está autorizada. Actualiza tu sesión.', true); return; }
        const posiciones: Record<number, PosicionSeguimiento> = {}, duplicados = new Set<number>();
        for (const valor of lista.micros) {
          const p = posicionValida(valor); if (!p || duplicados.has(p.microId)) continue;
          if (posiciones[p.microId]) { delete posiciones[p.microId]; duplicados.add(p.microId); } else posiciones[p.microId] = p;
        }
        for (const [id, p] of pendientes) if (!posiciones[id] || p.lastSeen > posiciones[id].lastSeen) posiciones[id] = p;
        for (const id of detenidosPendientes) if (posiciones[id]) posiciones[id] = { ...posiciones[id], status: 'detenido' };
        cancelar(espera); pendientes.clear();
        publicar({ posiciones, finalizados: new Set(detenidosPendientes), sincronizado: true, aviso: null });
        detenidosPendientes.clear();
      });
      escuchar(socket, 'micro:position', dato => {
        const p = posicionValida(dato); if (!p || !socket.connected) return;
        const anterior = pendientes.get(p.microId) ?? estado.posiciones[p.microId];
        if (anterior && p.lastSeen <= anterior.lastSeen) return;
        if (!estado.sincronizado) { pendientes.set(p.microId, p); detenidosPendientes.delete(p.microId); return; }
        const finalizados = new Set(estado.finalizados); finalizados.delete(p.microId);
        publicar({ posiciones: { ...estado.posiciones, [p.microId]: p }, finalizados });
      });
      escuchar(socket, 'micro:offline', dato => {
        const e = objeto(dato), p = e && idValido(e.microId) ? estado.posiciones[e.microId] : null;
        if (!estado.sincronizado || !p || e?.lastSeen !== p.lastSeen || p.status === 'detenido') return;
        publicar({ posiciones: { ...estado.posiciones, [p.microId]: { ...p, status: 'desconectado' } } });
      });
      escuchar(socket, 'micro:stopped', dato => {
        const id = objeto(dato)?.microId; if (!idValido(id) || !catalogo.has(id) || !socket.connected) return;
        // El evento carece de fecha/ruta. Solo afecta IDs confirmados del mismo
        // socket; conserva su última lectura como histórica y admite fin sin GPS.
        if (!estado.sincronizado) { detenidosPendientes.add(id); return; }
        const p = estado.posiciones[id], finalizados = new Set(estado.finalizados); finalizados.add(id);
        publicar({ finalizados, posiciones: p ? { ...estado.posiciones, [id]: { ...p, status: 'detenido' } } : estado.posiciones });
      });
      escuchar(socket, 'admin:revoked', () => fallar('El servidor retiró o no pudo confirmar el acceso. Actualiza tu sesión.', true));
      escuchar(socket, 'connect_error', () => {
        if (socket.active === false) fallar('El servidor no pudo autorizar el seguimiento. Actualiza tu sesión o reintenta.', true);
        else publicar({ conexion: 'recuperando', sincronizado: false });
      });
      escuchar(socket, 'disconnect', motivo => {
        cancelar(espera); pendientes.clear(); detenidosPendientes.clear();
        if (motivo === 'io server disconnect') { fallar('El servidor cerró la sesión de seguimiento. Actualiza tu sesión.', true); return; }
        publicar({ conexion: 'recuperando', sincronizado: false }); limitar();
      });
      escuchar(socket.io, 'reconnect_attempt', () => publicar({ conexion: 'recuperando', sincronizado: false }));
      escuchar(socket.io, 'reconnect_failed', () => fallar('No se pudo recuperar el seguimiento. Puedes reintentar.'));
      function actualizarHora() { if (!vigente()) return; publicar({}); tic = reloj.esperar(actualizarHora, 1000); }
      tic = reloj.esperar(actualizarHora, 1000); socket.connect();
    }).catch(() => { if (vigente()) fallar('No se pudo comprobar la sesión. Revisa tu conexión y reintenta.', true); });
  }
  return {
    leer: () => estado,
    suscribir(fn: () => void) { const primero = oyentes.size === 0; oyentes.add(fn); if (primero) iniciar(); return () => { oyentes.delete(fn); if (!oyentes.size) liberar?.(); }; },
    reintentar() { liberar?.(); if (oyentes.size) iniciar(); },
  };
}
