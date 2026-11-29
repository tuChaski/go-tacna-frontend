import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BusFront, RefreshCw } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { errorAdministracion, listarRegistros } from '../../services/administracion';
import { useLecturaPublica } from '../consulta-publica/useLecturaPublica';
import VisorMapaPublico from '../consulta-publica/VisorMapaPublico';
import { cargarFlota } from './catalogo-flota';
import type { MicroFlota } from './catalogo-flota';
import { useSeguimientoFlota } from './useSeguimientoFlota';
import { EstadoConexionPublico, SenalUnidad } from './EstadoSeguimientoPublico';
import { senalSeguimiento } from './contrato-seguimiento';
import type { EstadoSeguimiento } from './contrato-seguimiento';
import '../consulta-publica/consulta-publica.css';
import './monitoreo-empresa.css';

export function MonitoreoEmpresa({ empresaId }: { empresaId: number }) {
  const { retrySession } = useAuth();
  const [revision, establecerRevision] = useState(0), [pagina, establecerPagina] = useState(1);
  const [seleccion, establecerSeleccion] = useState<number | null>(null);
  const origen = useRef<HTMLElement | null>(null), tituloDetalle = useRef<HTMLHeadingElement>(null);
  const cargar = useCallback(async (signal: AbortSignal) => {
    try {
      return await cargarFlota(empresaId, signal, (page, empresa, signal) => listarRegistros('micros', { empresa_id: empresa, page, per_page: 100 }, signal));
    } catch (error) {
      if (error instanceof Error && !('isAxiosError' in error)) throw error;
      throw errorAdministracion(error);
    }
  }, [empresaId]);
  const lectura = useLecturaPublica(`${empresaId}-${revision}`, cargar);
  const seguimiento = useSeguimientoFlota(empresaId, lectura.datos ?? null);
  const bloqueado = seguimiento.estado.conexion === 'sin-permiso';
  const unidades = bloqueado ? [] : lectura.datos ?? [], ultima = Math.max(1, Math.ceil(unidades.length / 12));
  const elegida = unidades.find(m => m.id === seleccion);
  const seleccionar = useCallback((id: number, elemento: HTMLElement) => {
    origen.current = elemento; establecerSeleccion(id);
    const indice = lectura.datos?.findIndex(m => m.id === id) ?? -1;
    if (indice >= 0) establecerPagina(Math.floor(indice / 12) + 1);
  }, [lectura.datos]);
  useEffect(() => { if (elegida) tituloDetalle.current?.focus(); }, [elegida]);
  function cerrarDetalle() {
    (origen.current?.isConnected ? origen.current : document.getElementById(`sg-micro-${seleccion}`))?.focus();
    establecerSeleccion(null);
  }
  function estadoUnidad(m: MicroFlota): EstadoSeguimiento {
    const recibida = seguimiento.estado.posiciones[m.id];
    // Una lectura REST sirve como última posición; no adquiere frescura por
    // tener el socket abierto ni reemplaza la confirmación de su snapshot.
    return { conexion: seguimiento.estado.conexion, ahora: seguimiento.estado.ahora, aviso: null,
      sincronizado: Boolean(recibida && seguimiento.estado.sincronizado),
      posicion: recibida ?? m.ultimaPosicion, finalizado: seguimiento.estado.finalizados.has(m.id) };
  }
  const microsMapa = unidades.flatMap(m => {
    const p = estadoUnidad(m).posicion;
    return p && m.rutaId ? [{ id: m.id, placa: m.placa, rutaId: m.rutaId,
      posicion: { latitud: p.lat, longitud: p.lng, fecha: new Date(p.lastSeen).toISOString() } }] : [];
  });
  const presentacionMarcadores = Object.fromEntries(unidades.map(m => {
    const senal = senalSeguimiento(estadoUnidad(m), seguimiento.caducidad);
    return [m.id, { historico: senal !== 'actualizada', texto: senal === 'actualizada' ? 'Posición actualizada' : senal === 'finalizado' ? 'Recorrido finalizado; última posición' : 'Última posición disponible; sin señal reciente confirmada' }];
  }));
  const actualizadas = unidades.filter(m => senalSeguimiento(estadoUnidad(m), seguimiento.caducidad) === 'actualizada').length;
  const nombresEstado: Record<string, string> = { disponible: 'Disponible', en_recorrido: 'En recorrido', mantenimiento: 'Mantenimiento', inactivo: 'Inactivo' };
  return <section className="sg-empresa" aria-labelledby="monitoreo-empresa-titulo">
    <div className="admin-page-heading"><h1 id="monitoreo-empresa-titulo">Monitoreo de flota</h1><p className="admin-description">Ubicación y señal de las unidades de tu empresa. El estado operativo y el seguimiento se muestran por separado.</p></div>
    <div className="consulta-publica sg-mapa-flota">
      <EstadoConexionPublico flota estado={{ ...seguimiento.estado, posicion: null }} reintentar={seguimiento.reintentar} />
      {bloqueado ? <div className="sg-bloqueo"><p>Las posiciones se retiraron porque el servidor no confirmó el acceso a esta empresa.</p><button type="button" className="admin-button admin-outline" onClick={retrySession}>Actualizar sesión</button></div>
        : <VisorMapaPublico ruta={null} flota={{ empresaId }} micros={microsMapa} seleccionado={seleccion} alSeleccionar={seleccionar} presentacionMarcadores={presentacionMarcadores} />}
    </div>
    <div className="sg-resumen-flota"><span><BusFront size={20} aria-hidden="true" />{lectura.cargando ? 'Consultando flota…' : lectura.error || bloqueado ? 'Catálogo no disponible' : `${unidades.length} unidades · ${actualizadas} con posición actualizada`}</span><button className="admin-button admin-outline" type="button" disabled={lectura.cargando} onClick={() => { establecerSeleccion(null); establecerPagina(1); establecerRevision(r => r + 1); }}><RefreshCw size={18} aria-hidden="true" />Actualizar flota</button></div>
    {elegida && <section className="admin-card sg-detalle-unidad" aria-labelledby="sg-detalle-titulo"><div className="sg-resumen-flota"><h2 id="sg-detalle-titulo" tabIndex={-1} ref={tituloDetalle}>{elegida.placa}</h2><button className="admin-button admin-outline" type="button" onClick={cerrarDetalle}>Cerrar detalle</button></div><p>{elegida.ruta}</p><p>Estado operativo: {nombresEstado[elegida.estado]}</p><SenalUnidad estado={estadoUnidad(elegida)} caducidad={seguimiento.caducidad} /><Link className="admin-back-link" to={`/admin/empresa/micros/${elegida.id}`}>Consultar registro de la unidad</Link></section>}
    {lectura.error ? <p className="admin-card" role="alert">{lectura.error}</p> : !lectura.cargando && !bloqueado && !unidades.length ? <p className="admin-card">No hay micros registrados en esta empresa.</p> : !lectura.cargando && !bloqueado && <>
      <ul className="sg-lista-flota">{unidades.slice((pagina - 1) * 12, pagina * 12).map(m => <li className="admin-card" key={m.id}><button type="button" className="sg-seleccionar-unidad" id={`sg-micro-${m.id}`} aria-pressed={seleccion === m.id} onClick={e => seleccionar(m.id, e.currentTarget)}><BusFront size={22} aria-hidden="true" /><strong>{m.placa}</strong><span>Ver en el mapa y detalle</span></button><p>{m.ruta}</p><dl><div><dt>Estado operativo</dt><dd>{nombresEstado[m.estado]}</dd></div></dl><SenalUnidad estado={estadoUnidad(m)} caducidad={seguimiento.caducidad} /></li>)}</ul>
      {ultima > 1 && <nav className="sg-paginas-flota" aria-label="Páginas de la flota"><button className="admin-button admin-outline" disabled={pagina <= 1} onClick={() => establecerPagina(p => p - 1)}>Anterior</button><span>Página {pagina} de {ultima}</span><button className="admin-button admin-outline" disabled={pagina >= ultima} onClick={() => establecerPagina(p => p + 1)}>Siguiente</button></nav>}
    </>}
  </section>;
}
