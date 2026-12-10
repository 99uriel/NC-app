# CLAUDE.md — NC-app

Lee primero `AGENTS.md` (reglas obligatorias) y después `docs/traspaso-claude-code.md`
(estado actual y qué sigue). Resumen de lo que no se negocia:

- El usuario (Uriel) es contador, no programador. Responde siempre en español sencillo.
- Presupuesto $0 MXN. Repo público: nada de credenciales, tokens ni datos reales de clientas.
- Una tarea = una rama `estructura/<tema>`. Commits pequeños, en español, en infinitivo,
  con la línea `Agente: [CLAUDE] Claude`.
- Antes de terminar: `npx tsc --noEmit`, `npx expo lint` y `npx jest` deben pasar.
- Pregunta antes de: borrar o renombrar archivos, cambiar el esquema SQLite local, agregar dependencias.
- Informe final con 4 secciones: Qué cambié / Cómo lo comprobé / Qué podría fallar / Siguiente paso sugerido.
- Nunca probar contra datos reales ni la base de producción sin respaldo.
- No exponer el servidor de la PC a internet sin autorización escrita de Uriel.
