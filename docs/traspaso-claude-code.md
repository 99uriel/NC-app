# Traspaso a Claude Code

Fecha: 10 dic 2026. Este documento deja el proyecto listo para continuar en Claude Code.

> **Al día (10 dic 2026, noche):** el estado vigente, las ramas y lo que sigue están en
> `docs/contexto/README.md`, y los pendientes en `AGENTS.md`. La tabla de abajo es histórica.

## Ramas y estado

| Rama | Contenido | ¿En GitHub? |
|---|---|---|
| `estructura/esqueleto` | Fase 0: esqueleto Expo | Sí (`3d6e836` + cambio de paquete `c2be0aa`) |
| `estructura/lectura` | Fase 1: Inicio, Pedidos, detalle, Agenda, Listos | **No**, solo en este repo local |
| `estructura/escritura-offline` | Fase 2 (base): capa de datos, caché, cola de envíos, motor de sincronización, reglas del borrador de pedido | **No**, solo en este repo local |

`estructura/escritura-offline` parte de `estructura/lectura`. Desde la computadora de Uriel hay que subirlas:

```
git push -u origin estructura/lectura
git push -u origin estructura/escritura-offline
```

(El entorno donde se construyó no tenía un token válido de GitHub, por eso no se pudo subir desde allá.)

## Qué ya está hecho en la Fase 2

- `src/db/`: interfaz `Db` (expo-sqlite en la app, `node:sqlite` en pruebas), cola de transacciones una a la vez, metadatos locales.
- `src/sync/cache.ts`: caché de respuestas del servidor y lectura sin conexión con los mismos filtros y orden que el servidor.
- `src/sync/outbox.ts`: cola de pedidos por enviar (estados pending / sent / conflict / rejected, máx. 5 intentos).
- `src/sync/engine.ts`: `syncAll` sube la cola en orden y luego descarga.
- `src/orders/draft.ts`: reglas del pedido nuevo (totales, anticipo, horario del taller, teléfono, llave de idempotencia).
- Cliente de API: `config()`, `searchClients()`, `createOrder()`.
- Pruebas: 80 pruebas unitarias + 15 de contrato contra el servidor real.

## Avance con Claude Code (10 dic 2026)

Hecho en `estructura/escritura-offline` (los 7 puntos de abajo):

- `app/nuevo-pedido.tsx`: pedido nuevo. Busca la clienta en la PC o en la copia local, avisa si parece duplicada (pide marcar "Es otra clienta" para mandar `confirm_new`), medidas, servicios del catálogo activo y libres, pago (completo, anticipo con botón "50 %" o paga al entregar) y método, día y hora de entrega con el horario del taller, motivo de horario especial, ubicación, número de prendas, prendas y notas. Guarda en la cola de envíos y abre Pendientes.
- `app/pendientes.tsx`: la cola, con su estado. Lo rechazado o en conflicto se puede reintentar o descartar (descartar pide confirmación).
- `src/auth/AuthProvider.tsx`: sincroniza al entrar, al volver a la app y cada minuto mientras no haya conexión o haya algo por enviar; botón manual en el indicador. No se agregó NetInfo (sería una dependencia nueva): la red recuperada se detecta con ese reintento cada minuto.
- Lectura con respaldo (`read` en `AuthProvider`, `src/sync/fallback.ts`): Inicio, Pedidos, detalle, Agenda y Listos usan la copia local si la PC no responde.
- Entrada sin conexión con el último usuario (solo nombre, rol, permisos y zona; nunca contraseña ni token). Al abrir sin red entra solo; en la pantalla de acceso hay un botón "Seguir sin conexión como …". Cerrar sesión a propósito borra esa entrada.
- `src/components/SyncStatus.tsx`: "En línea / Sin conexión · N por enviar · N por revisar", última sincronización y botón "Sincronizar ahora". Está en Inicio y en Pendientes.
- Pruebas nuevas: `tests/screens-fase2.test.tsx`, `tests/auth.test.tsx` y casos en `draft`, `format` y `offline`. Total: 109 pruebas sin servidor.

Pendiente de comprobar en la PC: la prueba de contrato contra office-8-bit en modo demo (no se tocó el cliente de API) y un pedido real de punta a punta en el celular.

## Ajustes, certificado y Fase 3 (10 dic 2026, tarde)

- `estructura/ajustes-fase2`: fecha y hora de entrega con el calendario y el reloj del teléfono
  (`@react-native-community/datetimepicker`), botón "Es otra clienta: enviar como nueva" en
  Pendientes cuando la PC rechaza por clienta duplicada, y bloqueo con huella, patrón o PIN del
  celular (`expo-local-authentication`). Dependencias aprobadas por Uriel.
- `estructura/certificado-nc`: autoridad local de NC, APK que solo confía en ella para la
  dirección de Office 8-Bit. Ver `docs/certificado-nc.md`.
- `estructura/fase3-cobros`: plan en `docs/plan-fase3.md` y registro de cobros (abonos) sin
  duplicados.

## Lo que faltaba en la Fase 2 (la parte visible)

1. Pantalla **Nuevo pedido**: buscar clienta (con aviso de duplicado y `confirm_new`), medidas, servicios del catálogo, tipo y método de pago, anticipo (con ayuda "50 %"), fecha y hora de entrega, ubicación, número de prendas, notas y motivo de horario especial.
2. Pantalla de **pendientes por enviar** (cola): reintentar o descartar los `conflict` / `rejected`.
3. Integrar `syncAll` en `AuthProvider`: al iniciar sesión, al volver a primer plano o recuperar red, y botón manual.
4. Las pantallas de lectura deben caer al caché (`src/sync/cache.ts`) cuando no hay conexión.
5. Inicio de sesión sin conexión usando el último usuario guardado (`saveLastUser`). Sin guardar contraseñas.
6. Indicador "sin conexión / N por enviar / última sincronización".
7. Pruebas de pantalla para lo nuevo.

## Decisiones que necesitan la aprobación de Uriel

- **Tablas locales nuevas** fuera del esquema NC: `cache_orders`, `cache_clients`, `cache_config`, `outbox` (además de `local_meta`). **Aprobadas por Uriel** el 10 dic 2026. Están en `src/db/local.ts`.
- **Sin copia del esquema NC en el celular.** Las 19 tablas de la PC que se creaban vacías (`src/db/schema.ts`) se quitaron porque la app nunca las usó. **Aprobado por Uriel** el 11 dic 2026, tras la auditoría. Los celulares ya instalados las conservan vacías hasta reinstalar; no estorban.
- **Llave de firma propia** (`plugins/withNcSigning.js`, variable `NC_FIRMA`) y carpeta `D:\NC-certificados` solo para el usuario `pc`, el sistema y los administradores. **Aprobado por Uriel** el 11 dic 2026, tras la revisión de seguridad. El primer cambio a esta llave obliga a desinstalar la app una vez (sincronizar antes). Ver `docs/certificado-nc.md`.
- **Enlaces externos (`ncapp://...`) siempre abren Inicio** (`app/+native-intent.tsx`), sin respaldo de Google (`allowBackup: false`) y sin permisos de dibujar sobre otras apps ni de almacenamiento. Si algún día hace falta un enlace a una pantalla, se permite a propósito ahí.
- Dependencias agregadas en fases 0–1 (`react-dom`, `react-native-reanimated`, `react-native-worklets`, herramientas de prueba): ya se informaron antes.

## Cómo comprobar el proyecto

```
npm ci
npx tsc --noEmit
npx expo lint
npx jest
```

En el proyecto usa `npx tsc`, no `tsc` suelto (la versión global puede ser distinta).

### Prueba de contrato (servidor real, datos temporales)

Se corre contra `office-8-bit` en modo demo, nunca contra la base real:

1. En la carpeta de `office-8-bit`, apartar o respaldar `Datos NC` y arrancar el servidor (`python server.py`).
2. `NC_CONTRACT_URL=http://127.0.0.1:8080 npx jest --config jest.contract.config.js`
3. Detener el servidor y restaurar la carpeta.

En Windows (PowerShell): `$env:NC_CONTRACT_URL="http://127.0.0.1:8080"; npx jest --config jest.contract.config.js`.

Se puede repetir sin reiniciar el servidor. Por HTTPS: agrega `NODE_EXTRA_CA_CERTS` con la ruta de `nc-ca.pem`. Paso a paso de la prueba en ROCKET y el Motorola: `docs/guia-prueba-noche.md`.

### Revisar que compile para Android

`npx expo export --platform android --output-dir <carpeta-temporal>`

## Contrato con el servidor (lo importante)

- Cookie de sesión `nc_sesion` (HttpOnly, SameSite=Strict); en escrituras, cabecera `X-NC-CSRF`; el `Origin` debe coincidir con el configurado.
- `GET me` sin sesión devuelve 200 sin `user`; el cliente lo convierte en `unauthorized`.
- Importes en centavos MXN; zona `America/Monterrey`; `due_local` = `YYYY-MM-DDTHH:MM`.
- `request_key` de 16–128 caracteres `[A-Za-z0-9_-]` más el hash del JSON: repetir con el mismo cuerpo devuelve el mismo pedido; misma llave con otro cuerpo → 409.
- Clienta duplicada (nombre/teléfono) → 409 salvo `confirm_new: true`.
- Entregas: lun–vie 9:00–19:00, sáb 9:00–15:00, domingo cerrado (si no, 422 salvo `schedule_reason`).
- Anticipo mayor a 0 y menor al total (pago completo = `complete`). Páginas de 50.

## Pendiente conocido: certificado de la PC

Android no confía por defecto en certificados instalados por el usuario. Antes de probar el inicio de sesión en el Motorola Edge 70 hay que decidir cómo se confía en el certificado de la PC (permitirlo en la configuración de red de la app o empaquetar el certificado). Uriel dijo: "eso lo vemos antes de probar el login".

## Aviso honesto

Durante la Fase 2 el entorno de trabajo se reinició y se perdió un avance sin guardar; se reconstruyó desde la conversación y se volvió a verificar (tipos, lint, 80 pruebas, 15 de contrato, compilación Android). Revisa los commits de `estructura/escritura-offline` con calma.

## Mensaje sugerido para pegar en Claude Code

> Lee `CLAUDE.md`, `AGENTS.md` y `docs/traspaso-claude-code.md`. Estás en la rama `estructura/escritura-offline`. Verifica que tipos, lint y pruebas pasen. Luego continúa la Fase 2 con la pantalla "Nuevo pedido" (punto 1 de lo que falta). Pregúntame antes de cambiar el esquema local o agregar dependencias, y termina con el informe de 4 secciones en español sencillo.
