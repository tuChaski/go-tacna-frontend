# Entrega T060 · 28 de noviembre de 2026

T060 está implementada y verificada con backend/develop `6112532` (PR #11).
Se completaron seguimiento público y monitoreo protegido de empresa.
Rama: `feature/T060-monitoreo-websocket`. Destino del PR: **develop**.
No se ejecutaron operaciones de escritura de Git.

## Cambios principales

- Transporte público y privado separados; `/admin` utiliza JWT renovado con T102.
- Snapshot administrativo, validación de empresa/ruta/unidad, rechazo de lecturas
  antiguas y retirada de datos al revocarse o no poder confirmarse el acceso.
- Mapa de todas las posiciones autorizadas, sin limitarlo a las 12 tarjetas
  visibles. Selección y foco sincronizados entre marcador, página y detalle.
- Reutilización del mapa de T058, conservando cámara y marcadores al actualizar.
- Finalización compatible con el backend que excluye detenidos de snapshots.
- Estados independientes de catálogo, transporte y GPS; última lectura histórica
  y ausencia de posición se presentan sin simular seguimiento vigente.
- Limpieza de conexiones, listeners y temporizadores al navegar, cambiar
  empresa/identidad/token, cerrar sesión o montar/desmontar en StrictMode.

## Resultados de la verificación

| Comprobación | Resultado |
| --- | --- |
| Lint, build y tipos de escenas | Correctos |
| Pruebas unitarias frontend | **177/177** |
| Navegador controlado | **160/160**: 62 públicas, 61 del visor y 37 de T060 |
| HTTP/Socket.IO con handlers Node, autorización simulada | **14/14** |
| Circuito completo con stack real aislado | **23/23** |
| Pruebas existentes del backend realtime | **11/11**, sin editar backend |
| Lecturas de la API local | 21 solicitudes, 4 rutas y 3 unidades; sin escrituras ni aviso de datos personales |
| `git diff --check` | Correcto |

El circuito completo usó Laravel, PostgreSQL/PostGIS, gateway, Node y navegador
reales. Comprobó un reporte HTTP autenticado de conductor de QA, persistencia,
eventos públicos/administrativos, aislamiento entre empresas, una unidad fuera
de la página visible, recuperación tras reiniciar Node, rotación de JWT,
finalización y retirada de posiciones tras desactivar la cuenta de QA.

Las coordenadas, usuarios y unidades del stack efímero son ficticios. No se
afirma GPS medido con un teléfono físico ni pruebas con personas reales.
El código y dependencias backend se montaron de solo lectura; storage/cache/BD
fueron temporales. Se retiraron solo contenedores/red de esa ejecución, con
verificación de su etiqueta de propietario. No se usaron registros actuales
para provocar eventos ni se ejecutaron sus migraciones o seeders.

En navegador se verificaron 320/390/768/1440 px, zoom nativo al 200 %, reducción
de movimiento, foco, cámara, errores, permisos y cambios de sesión/empresa.
Las capturas e informes están ignorados por Git, en `pruebas/resultados-web/`:
`informe-t060.json`, `informe-t060-completo.json` y `t060-*.png`.

Permanece la advertencia de chunks grandes del mapa/3D. El build Docker previo
informó avisos de auditoría de dependencias; no se cambiaron dependencias ni
`package-lock.json` y no se ejecutó `npm audit fix`.

## Revisión local y reproducción

- Web: `http://localhost:8001/mapa`.
- Empresa: `http://localhost:8001/admin/empresa/monitoreo`, con sesión propia.
- Se actualizó solo Node para cargar `/admin` y `CORE_API_URL`, y se construyó
  el frontend actual. PostgreSQL y Laravel conservaron su ejecución.
- Vite requiere configurar su origen CORS; la revisión local usa Docker en 8001.

Los comandos y requisitos de pruebas están en [README.md](README.md#verificación-reproducible).
`npm.cmd run test:seguimiento:completo` crea su stack aislado y lo retira al
terminar. Requiere Docker Desktop, Chrome e imágenes/dependencias del entorno
local ya instaladas.

## Git manual

Primero confirmar la rama y revisar los cambios:

```powershell
git branch --show-current
git status --short
git diff --stat
git diff --check
git diff
```

La rama debe ser `feature/T060-monitoreo-websocket`. Añadir solo estos archivos
de T060 (el directorio de seguimiento completo es nuevo):

```powershell
$archivosT060 = @(
  '.env.example'
  'README.md'
  'package.json'
  'tsconfig.pruebas.json'
  'vite.config.ts'
  'src/modulos/seguimiento'
  'src/modulos/administracion/PanelAdministracion.tsx'
  'src/modulos/consulta-publica/ConsultaPublica.tsx'
  'src/modulos/consulta-publica/VisorMapaPublico.tsx'
  'src/modulos/consulta-publica/motor-mapa.ts'
  'src/modulos/consulta-publica/datos-mapa.ts'
  'src/modulos/consulta-publica/contrato-publico.ts'
  'src/modulos/consulta-publica/README.md'
  'pruebas/comprobacion-web.mjs'
  'pruebas/escena-visor.tsx'
  'pruebas/visor-mapa.test.mjs'
  'pruebas/seguimiento.test.mjs'
  'pruebas/flota-seguimiento.test.mjs'
  'pruebas/integracion-seguimiento.mjs'
  'pruebas/integracion-t060-completa.mjs'
  'pruebas/comprobacion-seguimiento.mjs'
  'pruebas/comprobacion-servidor.mjs'
  'pruebas/transporte-seguimiento.ts'
  'pruebas/transporte-flota.ts'
  'pruebas/teselas-locales.ts'
  'pruebas/fixtures-t060.php'
  'pruebas/escena-monitoreo.html'
  'pruebas/escena-monitoreo.tsx'
  'pruebas/escena-t060-integrada.html'
  'pruebas/escena-t060-integrada.tsx'
)
git add -- $archivosT060
git diff --cached --check
git diff --cached --stat
git diff --cached
```

Tras revisar el contenido preparado:

```powershell
git commit -m "feat(seguimiento): completa monitoreo de rutas y flotas" -m "Integra el namespace administrativo y verifica el circuito aislado con Laravel, PostgreSQL y Socket.IO. Refs: #96"
git push -u origin feature/T060-monitoreo-websocket
```

Título del PR: `feat(seguimiento): completa monitoreo de rutas y flotas`.
Descripción lista para copiar: [PR_T060.md](PR_T060.md).

```powershell
gh pr create --base develop --head feature/T060-monitoreo-websocket --title "feat(seguimiento): completa monitoreo de rutas y flotas" --body-file src/modulos/seguimiento/PR_T060.md
```

El cierre de la issue y la aceptación del PR quedan a cargo de Alex/equipo.
