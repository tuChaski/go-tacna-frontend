import { idValido, objeto } from './contrato-seguimiento.ts';
import { posicionDesdeRest } from './posicion-rest.ts';
import type { PosicionSeguimiento } from './contrato-seguimiento.ts';

export interface MicroFlota { id: number; placa: string; ruta: string; rutaId: number | null; estado: string; ultimaPosicion: PosicionSeguimiento | null }
export interface PaginaFlota { data: unknown[]; meta: { current_page: number; last_page: number; total: number } }
export type LeerFlota = (pagina: number, empresaId: number, signal: AbortSignal) => Promise<PaginaFlota>;

/** Lee el catálogo completo antes de paginar la presentación. La comprobación
 * local evita mostrar una respuesta incoherente, pero NO autoriza el canal:
 * el backend debe comprobar empresa y sesión en cada lectura/suscripción. */
export async function cargarFlota(empresaId: number, signal: AbortSignal, leer: LeerFlota): Promise<MicroFlota[]> {
  if (!idValido(empresaId)) throw new Error('Selecciona una empresa vinculada a tu sesión.');
  const unidades: MicroFlota[] = [], ids = new Set<number>();
  let ultima: number | undefined, total: number | undefined;
  for (let pagina = 1; ; pagina++) {
    signal.throwIfAborted();
    const respuesta = await leer(pagina, empresaId, signal);
    signal.throwIfAborted();
    const meta = respuesta.meta;
    if (!Array.isArray(respuesta.data) || !meta || meta.current_page !== pagina || !idValido(meta.last_page)
      || !Number.isSafeInteger(meta.total) || meta.total < 0 || meta.last_page > 500
      || ultima !== undefined && ultima !== meta.last_page || total !== undefined && total !== meta.total) {
      throw new Error('El catálogo cambió o está incompleto. Actualiza la flota para consultarlo de nuevo.');
    }
    ultima = meta.last_page; total = meta.total;
    for (const valor of respuesta.data) {
      const m = objeto(valor), ruta = objeto(m?.ruta);
      if (!m || !idValido(m.id) || m.empresa_id !== empresaId || ids.has(m.id) || typeof m.placa !== 'string' || !m.placa.trim()
        || typeof m.estado !== 'string' || !['disponible', 'en_recorrido', 'mantenimiento', 'inactivo'].includes(m.estado)) {
        throw new Error('No se pudo verificar el alcance o el formato de la flota recibida.');
      }
      ids.add(m.id);
      unidades.push({ id: m.id, placa: m.placa.slice(0, 40), estado: m.estado as string,
        rutaId: idValido(m.ruta_id) ? m.ruta_id : null,
        ultimaPosicion: idValido(m.ruta_id) ? posicionDesdeRest(m.ultima_posicion, m.id, m.ruta_id) : null,
        ruta: typeof ruta?.nombre_ruta === 'string' ? ruta.nombre_ruta.slice(0, 180) : 'Sin ruta asignada' });
    }
    if (pagina >= ultima) {
      if (unidades.length !== total) throw new Error('El catálogo está incompleto. Actualiza la flota.');
      return unidades;
    }
  }
}
