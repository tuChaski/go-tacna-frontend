import { createContext } from 'react';
import { crearTransporteSeguimiento } from './transporte-seguimiento';
/** La escena de pruebas puede inyectar un transporte aislado. La aplicación
 * siempre utiliza Socket.IO; no hay un modo de datos ficticios en producción. */
export const ContextoTransporteSeguimiento = createContext(crearTransporteSeguimiento);
