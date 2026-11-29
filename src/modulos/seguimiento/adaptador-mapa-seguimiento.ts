import type { MicroPublico } from '../consulta-publica/contrato-publico';
import type { EstadoSeguimiento } from './contrato-seguimiento';
/** La conversión a T058 usa un DTO validado y la identidad REST confirmada.
 * Nunca se deduce una placa desde el socket ni se utiliza historial privado. */
export function microConPosicion(micro: MicroPublico, estado: EstadoSeguimiento): MicroPublico {
  const p = estado.posicion;
  return { ...micro, posicion: p && p.microId === micro.id && p.rutaId === micro.rutaId
    ? { latitud: p.lat, longitud: p.lng, fecha: new Date(p.lastSeen).toISOString() } : null };
}
