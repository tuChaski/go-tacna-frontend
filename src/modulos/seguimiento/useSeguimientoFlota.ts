import { useContext, useMemo, useSyncExternalStore } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { sesionHttp } from '../../services/api';
import { configurarSeguimiento } from './configuracion-seguimiento';
import { ContextoTransporteSeguimiento } from './contexto-seguimiento';
import { crearControladorFlota } from './controlador-flota';
import type { MicroFlota } from './catalogo-flota';

export function useSeguimientoFlota(empresaId: number, micros: MicroFlota[] | null) {
  const { user, token } = useAuth(), fabrica = useContext(ContextoTransporteSeguimiento);
  const identidad = JSON.stringify(user ? [user.id, user.rol, user.empresas.map(e => e.id)] : null);
  const configuracion = useMemo(() => { try { return configurarSeguimiento(import.meta.env, window.location.origin); } catch { return null; } }, []);
  const controlador = useMemo(() => {
    void identidad; void token;
    return crearControladorFlota(empresaId, micros, configuracion, () => sesionHttp.renovarSiCorresponde(), fabrica);
  }, [empresaId, micros, configuracion, fabrica, identidad, token]);
  const estado = useSyncExternalStore(controlador.suscribir, controlador.leer);
  return { estado, reintentar: controlador.reintentar, caducidad: configuracion?.offlineAfterMs ?? 120000 };
}
