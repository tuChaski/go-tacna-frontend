import { Clock3, Radio, Route, Unplug, Wifi, WifiOff } from 'lucide-react';
import { senalSeguimiento } from './contrato-seguimiento';
import type { EstadoSeguimiento } from './contrato-seguimiento';
import './seguimiento.css';

const conexion = {
  inactivo: { texto: 'Selecciona un micro para consultar su señal', icono: Radio },
  conectando: { texto: 'Conectando al seguimiento', icono: Wifi },
  conectado: { texto: 'Conexión establecida', icono: Wifi },
  recuperando: { texto: 'Recuperando conexión', icono: Radio },
  'sin-conexion': { texto: 'Sin conexión de seguimiento', icono: WifiOff },
  configuracion: { texto: 'Seguimiento no disponible', icono: Unplug },
  'sin-permiso': { texto: 'Acceso al seguimiento no confirmado', icono: Unplug },
};
export function EstadoConexionPublico({ estado, reintentar, flota = false }: { estado: EstadoSeguimiento; reintentar: () => void; flota?: boolean }) {
  const presentacion = conexion[estado.conexion], Icono = presentacion.icono;
  return <section className={`sg-conexion sg-${estado.conexion}`} aria-label="Conexión de seguimiento">
    <div role="status"><Icono size={20} aria-hidden="true" /><div><strong>{presentacion.texto}</strong><p>{estado.aviso ?? (estado.conexion === 'conectado'
      ? estado.sincronizado ? flota ? 'Datos de la flota recibidos. Revisa la señal y la fecha de cada unidad.' : 'Datos de la ruta recibidos. Revisa la señal y la fecha de la unidad.' : 'Esperando confirmación de los datos del servidor…'
      : 'La búsqueda, el listado y el detalle continúan disponibles.')}</p></div></div>
    {(estado.conexion === 'sin-conexion' || estado.conexion === 'sin-permiso') && <button className="cp-boton cp-secundario" type="button" onClick={reintentar}>Reintentar seguimiento</button>}
  </section>;
}
const senales = {
  'sin-posicion': { texto: 'Ubicación no disponible', icono: Radio },
  actualizada: { texto: 'Posición actualizada', icono: Radio },
  ultima: { texto: 'Última posición disponible', icono: Clock3 },
  'sin-senal': { texto: 'Unidad sin señal', icono: WifiOff },
  finalizado: { texto: 'Recorrido finalizado', icono: Route },
};
export function SenalUnidad({ estado, caducidad }: { estado: EstadoSeguimiento; caducidad: number }) {
  const senal = senalSeguimiento(estado, caducidad), presentacion = senales[senal], Icono = presentacion.icono;
  const posicion = estado.posicion;
  return <span className={`sg-senal sg-senal-${senal}`}><span><Icono size={16} aria-hidden="true" />{presentacion.texto}</span>
    {posicion && <span className="sg-fecha">Último reporte: <time dateTime={new Date(posicion.lastSeen).toISOString()}>{new Date(posicion.lastSeen).toLocaleString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })} (Perú)</time></span>}
    {senal === 'ultima' && <span className="sg-fecha">Sin actualización reciente confirmada.</span>}
  </span>;
}
