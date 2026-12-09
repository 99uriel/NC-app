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

## Informe final (en español sencillo)

El usuario es contador y no programador. Termina cada tarea con:

- **Qué cambié:** archivos y propósito.
- **Cómo lo comprobé:** pruebas corridas y qué probaste.
- **Qué podría fallar:** riesgos o cosas que no pudiste probar.
- **Siguiente paso sugerido.**
