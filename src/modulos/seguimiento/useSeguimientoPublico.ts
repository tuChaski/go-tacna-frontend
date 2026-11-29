import { useContext, useMemo, useSyncExternalStore } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { configurarSeguimiento } from './configuracion-seguimiento';
import { ContextoTransporteSeguimiento } from './contexto-seguimiento';
import { crearControladorSeguimiento } from './controlador-seguimiento';

export function useSeguimientoPublico(rutaId: number | null, microId: number | null) {
  const { user } = useAuth();
  const fabrica = useContext(ContextoTransporteSeguimiento);
  // Un cambio de identidad cancela la conexión anterior. La renovación del
  // token no se envía al canal público ni lo transforma en un canal protegido.
  const identidad = JSON.stringify(user ? [user.id, user.rol, user.empresas.map(e => e.id)] : null);
  const configuracion = useMemo(() => {
    try { return configurarSeguimiento(import.meta.env, window.location.origin); } catch { return null; }
  }, []);
  const controlador = useMemo(() => {
    // La identidad forma parte del alcance del ciclo de vida, no de la sala.
    void identidad;
    return crearControladorSeguimiento(rutaId, microId, configuracion, fabrica);
  }, [rutaId, microId, identidad, configuracion, fabrica]);
  const estado = useSyncExternalStore(controlador.suscribir, controlador.leer);
  return { estado, reintentar: controlador.reintentar, caducidad: configuracion?.offlineAfterMs ?? 120000 };
}
