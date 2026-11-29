/** Aplicación real contra un stack de QA, sin adaptadores de datos ficticios.
 * Solo en desarrollo/loopback; el servidor objetivo debe ser un puerto local.
 * No se importa desde index.html ni se publica en el build de producción. */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../src/context/AuthContext';
import { useAuth } from '../src/hooks/useAuth';
import { PanelAdministracion } from '../src/modulos/administracion/PanelAdministracion';
import { ConsultaPublica } from '../src/modulos/consulta-publica/ConsultaPublica';
import api, { apiPublica } from '../src/services/api';
import { ContextoTransporteSeguimiento } from '../src/modulos/seguimiento/contexto-seguimiento';
import { crearTransporteSeguimiento } from '../src/modulos/seguimiento/transporte-seguimiento';
import type { FabricaSeguimiento } from '../src/modulos/seguimiento/transporte-seguimiento';
import { instalarTeselasLocales } from './teselas-locales';
import '../src/index.css';

const parametros = new URLSearchParams(location.search), puerto = Number(parametros.get('servidor'));
if (!import.meta.env.DEV || !['localhost', '127.0.0.1'].includes(location.hostname) || !Number.isSafeInteger(puerto) || puerto < 1024 || puerto > 65535) throw new Error('QA integrada requiere desarrollo y un puerto local válido.');
instalarTeselasLocales();
const base = 'http://127.0.0.1:' + puerto;
api.defaults.baseURL = apiPublica.defaults.baseURL = base + '/api/v1';
const transporte: FabricaSeguimiento = (config, sesion) => crearTransporteSeguimiento({ ...config, url: base }, sesion);
const admin = parametros.get('pantalla') === 'empresa';
if (admin) document.getElementById('root')!.className = 'admin-preview-root';

export function EmpresaIntegrada() {
  const { user, isLoading, logout, sessionError } = useAuth();
  if (isLoading) return <p role="status">Verificando sesión de QA…</p>;
  if (sessionError) return <p role="alert">{sessionError}</p>;
  if (user?.rol !== 'admin_empresa') return <p>Sesión de empresa no disponible.</p>;
  return <MemoryRouter initialEntries={['/admin/empresa/monitoreo']}><PanelIntegrado usuario={user} alSalir={() => { void logout(); }} /></MemoryRouter>;
}

import { Route, Routes } from 'react-router-dom';
import type { User } from '../src/types/auth';
export function PanelIntegrado({ usuario, alSalir }: { usuario: User; alSalir: () => void }) {
  return <Routes><Route path="/admin/empresa/*" element={<PanelAdministracion usuario={usuario} saliendo={false} alSalir={alSalir} />} /></Routes>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><AuthProvider><ContextoTransporteSeguimiento.Provider value={transporte}>{admin ? <EmpresaIntegrada /> : <ConsultaPublica />}</ContextoTransporteSeguimiento.Provider></AuthProvider></StrictMode>);
