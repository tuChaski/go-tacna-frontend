import { fechaValida, idValido, objeto, validarPosicion } from './contrato-seguimiento.ts';
import type { EstadoSeguimiento, PosicionSeguimiento } from './contrato-seguimiento.ts';
import type { ConfiguracionSeguimiento } from './configuracion-seguimiento.ts';
import type { EmisorSeguimiento, Escucha, FabricaSeguimiento, TransporteSeguimiento } from './transporte-seguimiento.ts';

export interface RelojSeguimiento {
  ahora(): number; esperar(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  cancelar(id: ReturnType<typeof setTimeout>): void;
}
const relojReal: RelojSeguimiento = {
  ahora: () => Date.now(), esperar: (fn, ms) => setTimeout(fn, ms), cancelar: id => clearTimeout(id),
};

/** Solo retiene la unidad confirmada en el catálogo REST de la ruta pública.
 * La selección limita presentación; no representa autorización de empresa. */
export function crearControladorSeguimiento(rutaId: number | null, microId: number | null,
  configuracion: ConfiguracionSeguimiento | null, fabrica: FabricaSeguimiento, reloj = relojReal) {
  const oyentes = new Set<() => void>();
  let estado: EstadoSeguimiento = { conexion: 'inactivo', sincronizado: false, posicion: null, ahora: reloj.ahora(), aviso: null };
  let socket: TransporteSeguimiento | null = null, generacion = 0;
  let liberar: (() => void) | null = null;
  function publicar(cambio: Partial<EstadoSeguimiento>) {
    estado = { ...estado, ...cambio, ahora: reloj.ahora() };
    for (const escuchar of oyentes) escuchar();
  }
  function iniciar() {
    if (!idValido(rutaId) || !idValido(microId)) return;
    if (!configuracion) { publicar({ conexion: 'configuracion', aviso: 'El seguimiento no está configurado correctamente.' }); return; }
    const ruta = rutaId, micro = microId, turno = ++generacion;
    let activo = true, cerrado = false, esperando = false, huboConexion = false;
    let pendiente: PosicionSeguimiento | null = null;
    let confirmarFinalizacion = false;
    let espera: ReturnType<typeof setTimeout> | undefined, tic: ReturnType<typeof setTimeout> | undefined;
    let limite: ReturnType<typeof setTimeout> | undefined;
    const listeners: { emisor: EmisorSeguimiento; evento: string; fn: Escucha }[] = [];
    const vigente = () => activo && turno === generacion;
    publicar({ conexion: 'conectando', sincronizado: false, posicion: null, aviso: null });
    const cliente = fabrica(configuracion); socket = cliente;
    function escuchar(emisor: EmisorSeguimiento, evento: string, fn: Escucha) {
      const protegida: Escucha = dato => { if (vigente() && !cerrado) fn(dato); };
      emisor.on(evento, protegida); listeners.push({ emisor, evento, fn: protegida });
    }
    function cancelarEspera() { if (espera !== undefined) reloj.cancelar(espera); espera = undefined; }
    function fallar(aviso: string) {
      cerrado = true;
      cancelarEspera(); esperando = false; pendiente = null;
      if (tic !== undefined) reloj.cancelar(tic);
      if (limite !== undefined) reloj.cancelar(limite);
      publicar({ conexion: 'sin-conexion', sincronizado: false, aviso });
      cliente.disconnect();
    }
    function limitarConexion() {
      if (limite !== undefined) reloj.cancelar(limite);
      limite = reloj.esperar(() => { if (vigente()) fallar('Se agotó el tiempo de conexión. Puedes reintentar el seguimiento.'); }, 45000);
    }
    function sincronizar() {
      // El protocolo no tiene requestId: nunca se superponen dos route:join.
      if (esperando || !cliente.connected) return;
      esperando = true; pendiente = null;
      publicar({ sincronizado: false });
      espera = reloj.esperar(() => { if (vigente()) fallar('El servidor no confirmó los datos de la ruta. Puedes reintentar.'); }, 5000);
      cliente.emit('route:join', ruta);
    }
    escuchar(cliente, 'connect', () => {
      if (limite !== undefined) reloj.cancelar(limite);
      huboConexion = true;
      // Cada conexión exige un snapshot nuevo. Ninguna posición de la conexión
      // anterior se mezcla con la nueva lista, aunque siga en la misma ruta.
      confirmarFinalizacion = false;
      publicar({ conexion: 'conectado', sincronizado: false, posicion: null, finalizado: false, aviso: null });
      esperando = false; cancelarEspera(); sincronizar();
    });
    escuchar(cliente, 'route:joined', dato => {
      const lista = objeto(dato);
      if (!esperando || !lista || lista.rutaId !== ruta || !Array.isArray(lista.micros)) return;
      const candidatos = lista.micros.filter(item => objeto(item)?.microId === micro);
      // Un snapshot ambiguo no confirma una unidad. Un registro malformado se
      // descarta sin convertirlo en ubicación ni aceptar campos adicionales.
      let posicion = candidatos.length === 1 ? validarPosicion(candidatos[0], ruta, micro, reloj.ahora()) : null;
      const anterior = estado.posicion;
      if (anterior && posicion && posicion.lastSeen < anterior.lastSeen) posicion = anterior;
      if (anterior && posicion?.lastSeen === anterior.lastSeen) {
        // Un snapshot repetido puede confirmar detenido/desconectado, pero no
        // mover coordenadas ni devolver frescura a un reporte de la misma fecha.
        const prioridad = { moviendo: 0, desconectado: 1, detenido: 2 };
        posicion = { ...anterior, status: prioridad[posicion.status] >= prioridad[anterior.status] ? posicion.status : anterior.status };
      }
      if (pendiente && (!posicion || pendiente.lastSeen > posicion.lastSeen)) posicion = pendiente;
      // El backend nuevo excluye detenidos del snapshot. Una ausencia tras
      // stopped confirma el cierre; una posición posterior conserva el viaje nuevo.
      const finalizado = confirmarFinalizacion && candidatos.length === 0 && !pendiente;
      if (finalizado && anterior) posicion = { ...anterior, status: 'detenido' };
      confirmarFinalizacion = false;
      esperando = false; pendiente = null; cancelarEspera();
      publicar({ sincronizado: true, posicion, finalizado, aviso: null });
    });
    escuchar(cliente, 'micro:position', dato => {
      if (!cliente.connected) return;
      const posicion = validarPosicion(dato, ruta, micro, reloj.ahora());
      if (!posicion) return;
      const anterior = pendiente ?? estado.posicion;
      if (anterior && posicion.lastSeen <= anterior.lastSeen) return;
      if (esperando) pendiente = posicion;
      else if (estado.sincronizado) publicar({ posicion, finalizado: false });
    });
    escuchar(cliente, 'micro:offline', dato => {
      const evento = objeto(dato), p = estado.posicion;
      // offline carece de ruta: solo se acepta para una unidad ya confirmada
      // por esta conexión y exactamente para la fecha de su última posición.
      if (!estado.sincronizado || !p || !evento || evento.microId !== micro || !fechaValida(evento.lastSeen, reloj.ahora())
        || evento.lastSeen !== p.lastSeen || p.status === 'detenido') return;
      publicar({ posicion: { ...p, status: 'desconectado' } });
    });
    escuchar(cliente, 'micro:stopped', dato => {
      // stopped no trae ruta ni fecha. Se confirma con un snapshot, en lugar
      // de dar por vigente un evento imposible de ordenar por sí solo.
      if (estado.sincronizado && objeto(dato)?.microId === micro) { confirmarFinalizacion = true; sincronizar(); }
    });
    escuchar(cliente, 'error', () => fallar('El servidor rechazó la consulta de seguimiento. El catálogo sigue disponible.'));
    escuchar(cliente, 'disconnect', motivo => {
      cancelarEspera(); esperando = false; pendiente = null;
      if (motivo === 'io server disconnect') { fallar('El servidor cerró el seguimiento. Puedes reintentar.'); return; }
      limitarConexion();
      if (estado.conexion !== 'sin-conexion') publicar({ conexion: 'recuperando', sincronizado: false, aviso: null });
    });
    escuchar(cliente, 'connect_error', () => publicar({ conexion: huboConexion ? 'recuperando' : 'conectando', sincronizado: false }));
    escuchar(cliente.io, 'reconnect_attempt', () => publicar({ conexion: 'recuperando', sincronizado: false }));
    escuchar(cliente.io, 'reconnect_failed', () => fallar('No se pudo establecer el seguimiento. Puedes reintentar; las rutas siguen disponibles.'));
    function actualizarHora() {
      if (!vigente() || cerrado) return;
      if (estado.posicion) publicar({});
      tic = reloj.esperar(actualizarHora, 1000);
    }
    tic = reloj.esperar(actualizarHora, 1000);
    limitarConexion();
    liberar = () => {
      activo = false; generacion++;
      cancelarEspera(); if (tic !== undefined) reloj.cancelar(tic);
      if (limite !== undefined) reloj.cancelar(limite);
      for (const { emisor, evento, fn } of listeners) emisor.off(evento, fn);
      if (cliente.connected) cliente.emit('route:leave', ruta);
      cliente.disconnect(); socket = null; liberar = null;
    };
    cliente.connect();
  }
  return {
    leer: () => estado,
    suscribir(fn: () => void) {
      oyentes.add(fn); if (oyentes.size === 1) iniciar();
      return () => { oyentes.delete(fn); if (!oyentes.size) liberar?.(); };
    },
    reintentar() { liberar?.(); if (oyentes.size) iniciar(); },
    conectado: () => socket?.connected ?? false,
  };
}
