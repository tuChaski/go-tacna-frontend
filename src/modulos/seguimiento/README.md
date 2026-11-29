# T060 · Seguimiento público y monitoreo de empresa

Implementación completada en `feature/T060-monitoreo-websocket`, para PR hacia
`develop`, integrada y comprobada con backend/develop `6112532` (PR #11).
La aceptación se verificó con reportes HTTP autorizados de conductores de QA,
Laravel, PostgreSQL/PostGIS, gateway, Node y navegador reales en un stack aislado.
Las coordenadas y cuentas de esa prueba son ficticias: no se afirma una medición
GPS de un dispositivo físico ni pruebas con personas reales.

## Pantallas y alcance

- `/mapa`: una ruta y una unidad confirmadas en REST, suscripción pública y
  marcador/fecha/señal sincronizados con tarjeta y detalle. Sin JWT en el canal público.
- `/admin/empresa/monitoreo`: catálogo completo de la empresa seleccionada y
  mapa de todas sus unidades con posición, incluso las de páginas de tarjetas
  distintas. Seleccionar un marcador abre su página y detalle. El estado operativo
  del catálogo y la señal GPS se presentan por separado.
- Administración general conserva empresas y cuentas, según el alcance acordado.
  No se añadieron módulos de supervisión general, ETA, pagos, aforo o Premium.

La autorización administrativa pertenece al servidor. Node valida el JWT con
Laravel y une las empresas permitidas; la selección local solamente decide cuál
de esas empresas se presenta. La prueba aislada comprobó que otro administrador
no recibe los eventos de una empresa ajena.

## Configuración y ejecución

```dotenv
VITE_API_BASE_URL=http://localhost:8001/api/v1
VITE_WS_URL=http://localhost:8001
VITE_WS_PATH=/socket.io/
VITE_WS_OFFLINE_AFTER_MS=120000
```

Ver [.env.example](../../../.env.example). No colocar secretos en `VITE_*`.
La URL admite únicamente un origen HTTP/HTTPS sin credenciales, parámetros ni
ruta; el path se configura aparte. Con HTTPS se rechaza contenido mixto.
Sin URL explícita se usa el origen de la API (o el de la página si es relativa).
El umbral debe coincidir con `OFFLINE_AFTER_MS` del servidor; por defecto 120 s.

Para revisar con la configuración local actual, utilizar el mismo origen Docker:
`http://localhost:8001/mapa` o `http://localhost:8001/admin/empresa/monitoreo`.
Vite en 5173 necesita que Node permita ese origen concreto en CORS; no se abrió
CORS con `*`. Los argumentos Vite se incorporan al compilar.

Desde infraestructura, para actualizar solo frontend:
```powershell
docker compose build frontend
docker compose up -d --no-deps --wait frontend
docker compose exec -T nginx nginx -t
docker compose exec -T nginx nginx -s reload
```

Al actualizar el código Node o su configuración interna:
```powershell
docker compose up -d --no-deps --wait websocket
docker compose exec -T nginx nginx -s reload
```

No se requieren migraciones ni seeders sobre los datos actuales para actualizar
la web. La recarga de Nginx renueva las IP internas después de recrear servicios.
El 502 de la revisión inicial provenía de IP antiguas; ya se resolvió.
PostgreSQL local: host `127.0.0.1`, puerto `5432`, base `gotacna_db`,
usuario `postgres`; contraseña en `DB_PASSWORD` del .env de infraestructura.

## Contratos de tiempo real

| Canal | Autenticación | Lista inicial y eventos |
| --- | --- | --- |
| Raíz pública | Ninguna | `route:join(rutaId)`, `route:leave(rutaId)`; `route:joined`, `micro:position/offline/stopped`, `error` |
| Namespace `/admin` | `auth: {token}` mediante Socket.IO | `fleet:joined {empresaIds,micros}` automático; `micro:position/offline/stopped`, `admin:revoked` |

No se inventó `fleet:join`: el servidor envía el snapshot al conectar y cuando
cambia el alcance. El JWT no se transmite en URL, logs ni al canal público.
Antes de crear el transporte privado se utiliza `sesionHttp.renovarSiCorresponde`
de T102. La rotación del token, identidad o empresa cierra el socket anterior
y construye una suscripción nueva. Revocación o autorización no confirmada
retiran las posiciones y la presentación del catálogo, sin reintentos infinitos.

DTO mínimo: `{microId,rutaId,lat,lng,speed,status,lastSeen}`.
`speed`: m/s; `lastSeen`: epoch en milisegundos; estados
`moviendo|detenido|desconectado`. No incluye empresa: el catálogo REST completo
confirma los IDs y rutas de cada unidad que puede presentar la empresa elegida.
Se descartan coordenadas/fechas/IDs inválidos, duplicados, lecturas antiguas y
unidades fuera del catálogo. Se toleran hasta 30 s de desfase futuro del reloj.

El catálogo privado conserva solo ID, placa, ruta, estado operativo y última
lectura autorizada. `ultima_posicion` REST puede presentarse como histórica,
pero nunca se vuelve fresca por abrir el socket. El catálogo público conserva
su separación de lecturas: T060 obtiene su GPS por Socket.IO y no por historial.
Se admiten microsegundos ISO de Carbon y se normalizan a milisegundos.

## Ciclo de vida y representación

Una instancia por suscripción, con listeners retirados al desmontar y Managers
independientes. StrictMode no deja conexiones simultáneas. Tres reintentos,
timeout de transporte de 8 s, límite de establecimiento/recuperación de 45 s y
espera de snapshot de 5 s. Agotarlos permite reintento manual.

La desconexión conserva la última lectura como histórica. Una conexión nueva
limpia las posiciones de la sesión anterior y exige otro snapshot. El mapa de
T058 mantiene instancia y cámara durante actualizaciones; el botón de encuadre
es explícito. Marcadores históricos se distinguen en gris y con texto. El listado
y detalle continúan disponibles ante fallos de transporte o gráficos.

`micro:stopped` no contiene fecha ni ruta. En público se confirma con una
nueva lista, que en el backend actualizado excluye la unidad finalizada; se
conserva su última lectura histórica o se muestra finalización sin fabricar GPS.
En /admin se acepta solo para IDs confirmados de la conexión actual. El orden
de un stream Socket.IO y la invalidación de sockets retirados delimitan esa
garantía: el contrato no tiene versión de recorrido ni orden global entre
conexiones. No se reutilizan eventos de una conexión anterior.

## Verificación reproducible

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd run test:mapa:tipos
node --test pruebas/autenticacion.test.mjs pruebas/sesion-http.test.mjs pruebas/rutas.test.mjs pruebas/consulta-publica.test.mjs pruebas/visor-mapa.test.mjs pruebas/identidad-publica.test.mjs
npm.cmd run test:seguimiento
npm.cmd run test:seguimiento:integracion
npm.cmd run test:seguimiento:completo
# Con Vite en 127.0.0.1:5173:
npm.cmd run test:seguimiento:web
# Lectura del entorno Docker local:
npm.cmd run test:publico:api
npm.cmd run test:seguimiento:servidor
```

- Pruebas unitarias: validación, caducidad, buffers, revocación, reintentos,
  limpieza, selección y flota completa.
- `test:seguimiento:integracion`: HTTP/Socket.IO reales con handlers backend y
  autorización Laravel simulada, solo en memoria.
- `test:seguimiento:completo`: stack real efímero independiente del proyecto
  `gotacna-local`. PostgreSQL temporal, core/gateway/Node con código y vendor
  montados de solo lectura, storage/cache temporales, proxy y Vite propios.
  Utiliza las imágenes y volúmenes de dependencias ya instalados en el entorno
  Docker local. No utiliza su volumen de datos, red ni cuentas.
- El stack completo crea cuentas y unidades ficticias únicamente después de
  comprobar el nombre y host de la BD de QA. Verifica GPS autorizado y persistido,
  permisos de dos empresas, paginación, reinicio de Node, rotación JWT,
  finalización y revocación. Retira únicamente contenedores/red con su etiqueta
  de propietario único, también si falla.
- Las pruebas de navegador controlado emplean REST/transporte ficticios. Las
  integradas usan servicios reales y solo sustituyen las teselas por un raster
  de QA propio para eliminar dependencia del proveedor durante la prueba.

Requiere Docker Desktop y Chrome local; `GOTACNA_CHROME` permite indicar su
ejecutable. Las escenas están limitadas a desarrollo y loopback; no se incluyen
en el build de producción. Informes/capturas quedan en
`pruebas/resultados-web/`, ignorado por Git. Los scripts escriben sus datos
de prueba únicamente en el stack efímero, nunca sobre registros actuales.

Resultados y Git manual: [entrega-t060.md](entrega-t060.md).
Cuerpo del PR: [PR_T060.md](PR_T060.md).
