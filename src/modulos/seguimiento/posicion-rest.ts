import { validarPosicionPublica } from '../consulta-publica/datos-mapa.ts';
import { objeto, validarPosicion } from './contrato-seguimiento.ts';

/** MicroPublicResource autoriza ahora ultima_posicion. Se selecciona esa lectura
 * mínima, sin recorrer historial, identidad del conductor ni recursos privados.
 * Su estado se considera histórico hasta confirmarlo mediante Socket.IO. */
export function posicionDesdeRest(valor: unknown, microId: number, rutaId: number, ahora = Date.now()) {
  const p = objeto(valor);
  if (!p) return null;
  const ubicacion = validarPosicionPublica({ longitud: p.longitud, latitud: p.latitud, fecha: p.fecha_hora });
  return ubicacion ? validarPosicion({ microId, rutaId, lat: ubicacion.latitud, lng: ubicacion.longitud,
    speed: p.velocidad, status: 'moviendo', lastSeen: Date.parse(ubicacion.fecha) }, rutaId, microId, ahora) : null;
}
