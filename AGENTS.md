# AGENTS.md — NC-app (Nancy Couture)

APK nativa para NC Operativo. Lee este archivo antes de tocar nada.

## Qué es

App nueva, con modelo propio para Nancy Couture. Usa las mismas
herramientas que Onenie Control (Expo, React Native, TypeScript,
NativeWind, SQLite, cámara, huella), pero no copia su modelo de
trabajo: nada de XML/CFDI, Excel de facturas ni inventario físico.

La fuente de verdad es el servidor local de office-8-bit en la PC
(`/api/operativo/`). La APK guarda copia local y sincroniza por Wi-Fi
privado. El modo demo nunca se mezcla con los datos reales.

## Presupuesto: $0 MXN

Solo herramientas locales o gratuitas. Sin servicios de paga ni
dependencias con licencia.

## Prohibido

- Credenciales, tokens, claves ni datos reales de clientas en código,
  pruebas, logs ni commits. Repo público.
- No exponer el servidor de la PC a internet para usar datos móviles
  sin que Uriel lo autorice por escrito, con contraseña y certificado.

## Cómo trabajar

1. Una tarea, un objetivo. Una rama por tarea (`estructura/<tema>`).
2. Commits pequeños, en español y en infinitivo.
3. El proyecto debe quedar funcionando al final de cada paso.
4. Antes de terminar: `tsc --noEmit` y `expo lint` deben pasar.
5. Cada cambio de lógica lleva una prueba o explica por qué no puede.
6. Pregunta antes de borrar o renombrar archivos, cambiar el esquema
   SQLite local o agregar dependencias.

## Identificadores de agentes

Al inicio de cada entrada en `Consejo.md` (cuando exista) y como
`Agente: ...` en PRs y commits:

- `[MUSE] Wannie (Muse)`
- `[GPT] ChatGPT`
- `[CODEX] Codex`
- `[CLAUDE] Claude`
- `[GEMINI] Gemini` — manual, por Uriel

## Pendientes (actualizado 1 ene 2027 por [CLAUDE] Claude)

Contexto completo para retomar: `docs/contexto/README.md`.

1. **Dar de alta los lugares del taller**, en la app (detalle de un pedido → Agregar estante) o en la PC
   (Perfil → Ubicaciones y servicios), con uso «Pendientes» o «Listos»: sin ellos la app no tiene dónde ubicar prendas. Uriel va a reacomodar los
   racks por letra y número (ejemplo: «Recibido A1»); no dar por hecho el estante por días.
2. **Armar otra APK** e instalarla encima: la del 29 dic 2026 todavía no guarda un archivo por PC
   (`src/db/servers.ts`). Hasta entonces, no conectar a una copia de prueba un celular con datos reales.
   Uriel regresa el 12 ene 2027: no armarla antes. Correr `npm ci` primero, porque deslizar entre
   secciones agregó dos dependencias.
3. **Prueba en el Motorola** con `docs/guia-prueba-noche.md`: folio de $600 con abono de $300 sin
   duplicar, comprobante sin conexión, cobrar y entregar sin conexión, y pedido completo de recepción a entrega. Hasta que Uriel la
   revise: nada de datos reales.
4. **Antes de repartir la APK**: una cuenta por persona con sus permisos revisados, y respaldo en USB
   de la llave de firma y de la autoridad del certificado.
5. **Después**: asignar trabajo desde el celular, leer el QR con la cámara, reportes. Las capturas de
   pantalla automáticas necesitan `react-native-web` (dependencia nueva): esperar permiso de Uriel.
6. Decisiones abiertas de la Fase 3: ver el final de `docs/plan-fase3.md`.
7. **Actualizar Office 8-Bit en ROCKET**, con respaldo antes: la versión instalada (52daded) no manda la meta de
   la semana (`goal_minor`), que la de GitHub sí trae.

## Informe final (en español sencillo)

El usuario es contador y no programador. Termina cada tarea con:

- **Qué cambié:** archivos y propósito.
- **Cómo lo comprobé:** pruebas corridas y qué probaste.
- **Qué podría fallar:** riesgos o cosas que no pudiste probar.
- **Siguiente paso sugerido.**
