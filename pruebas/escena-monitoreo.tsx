import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import api from '../src/services/api';
import { AuthContext } from '../src/context/auth-context';
import { ContextoTransporteSeguimiento } from '../src/modulos/seguimiento/contexto-seguimiento';
import { transporteFlotaFicticio } from './transporte-flota';
import { instalarTeselasLocales } from './teselas-locales';
import { PanelAdministracion } from '../src/modulos/administracion/PanelAdministracion';
import type { User } from '../src/types/auth';
import '../src/index.css';

if (!import.meta.env.DEV || !['localhost', '127.0.0.1'].includes(location.hostname)) throw new Error('Escena exclusiva de QA local.');
instalarTeselasLocales(); localStorage.setItem('token', 'token-ficticio-de-QA');
document.getElementById('root')!.className = 'admin-preview-root';
const parametros = new URLSearchParams(location.search), consultas: { empresa: number; pagina: number }[] = [];
api.defaults.adapter = async config => {
  const empresa = Number(config.params?.empresa_id ?? 1), pagina = Number(config.params?.page ?? 1);
  consultas.push({ empresa, pagina }); document.documentElement.dataset.consultasFlota = JSON.stringify(consultas);
  await new Promise(resolve => setTimeout(resolve, 50));
  if (parametros.has('prohibido')) throw { isAxiosError: true, response: { status: 403 } };
  if (config.signal?.aborted) throw new DOMException('Consulta ficticia cancelada', 'AbortError');
  const unidades = Array.from({ length: 25 }, (_, i) => ({ id: empresa * 100 + i + 1, empresa_id: empresa,
    placa: `QA-EMPRESA-${empresa}-${i + 1}`, ruta_id: empresa, estado: i % 2 ? 'en_recorrido' : 'disponible', ruta: { nombre_ruta: 'Ruta ficticia ' + empresa } }));
  const data = config.url === '/micros' ? unidades.slice((pagina - 1) * 10, pagina * 10) : [];
  return { data: { success: true, data, meta: { current_page: pagina, last_page: config.url === '/micros' ? 3 : 1, total: config.url === '/micros' ? 25 : 0 } }, config, headers: {}, status: 200, statusText: 'OK' };
};
const general = parametros.has('general');
const inicial: User = { id: 96001, nombre: 'Cuenta ficticia', apellido: 'T060', email: 'qa@example.invalid', rol: general ? 'admin_general' : 'admin_empresa',
  empresas: general ? [] : [{ id: 1, razonSocial: 'Empresa ficticia uno' }, { id: 2, razonSocial: 'Empresa ficticia dos' }] };
export function Escena() {
  const [usuario, establecerUsuario] = useState<User | null>(inicial);
  useEffect(() => {
    const cambiar = () => establecerUsuario({ ...inicial, id: 96002 });
    window.addEventListener('qa-cambiar-usuario', cambiar);
    return () => window.removeEventListener('qa-cambiar-usuario', cambiar);
  }, []);
  const salir = () => { localStorage.removeItem('token'); establecerUsuario(null); };
  return usuario ? <AuthContext.Provider value={{ user: usuario, token: 'token-ficticio-de-QA', isAuthenticated: true, isLoading: false, sessionError: null, sessionNotice: null, login: async () => usuario, register: async () => usuario, logout: async () => { salir(); return true; }, retrySession: () => establecerUsuario({ ...usuario }) }}><ContextoTransporteSeguimiento.Provider value={transporteFlotaFicticio}><MemoryRouter initialEntries={[general ? '/admin/monitoreo' : '/admin/empresa/monitoreo']}><Routes><Route path={general ? '/admin/*' : '/admin/empresa/*'} element={<PanelAdministracion usuario={usuario} saliendo={false} alSalir={salir} />} /></Routes></MemoryRouter></ContextoTransporteSeguimiento.Provider></AuthContext.Provider> : <p>Sesión ficticia cerrada.</p>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><Escena /></StrictMode>);
