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

## Pendientes (actualizado 21 dic 2026 por [CLAUDE] Claude)

Contexto completo para retomar: `docs/contexto/README.md`. Todo está en `main`, salvo la rama de
Codex `estructura/auditoria-rendimiento`.

1. **Revisar e integrar `estructura/auditoria-rendimiento`** (Codex, 20 dic): arranque más rápido y
   Gastos ajustado al contrato de la PC. Hoy, en `main`, la PC rechaza los gastos del celular.
2. **Prueba en el Motorola** con `docs/guia-prueba-noche.md`: la APK ya se instaló y se conectó
   (11 dic); falta instalar la APK nueva y el folio de $600 con abono de $300 por transferencia sin
   duplicar. Hasta que Uriel la revise: nada de datos reales.
3. **3.3 Entrega y cobro** (después de la prueba): ver `docs/plan-fase3.md`.
4. **Capturas de pantalla**: necesitan `react-native-web` (dependencia nueva, gratis): esperar el
   permiso de Uriel.
5. **Antes de repartir la APK** a las colaboradoras: crear la llave de firma definitiva (gratis,
   fuera de GitHub). La app ya sabe firmar con la llave propia de NC (`plugins/withNcSigning.js`).
6. Decisiones abiertas de la Fase 3: ver el final de `docs/plan-fase3.md`.

## Informe final (en español sencillo)

El usuario es contador y no programador. Termina cada tarea con:

- **Qué cambié:** archivos y propósito.
- **Cómo lo comprobé:** pruebas corridas y qué probaste.
- **Qué podría fallar:** riesgos o cosas que no pudiste probar.
- **Siguiente paso sugerido.**
