# Nancy Couture

APK nativa para Nancy Couture — NC Operativo: pedidos, clientas y medidas,
cobros y anticipos, etapas de producción, agenda y entregas.

La PC de la oficina sigue siendo la fuente de verdad, con el servidor
local de [office-8-bit](https://github.com/99uriel/office-8-bit)
(`/api/operativo/`). Esta app guarda una copia local en el celular y
sincroniza cuando vuelve al Wi-Fi privado de la casa. Sin internet
también guarda, y luego sube los cambios.

## Herramientas

Las mismas que Onenie Control, adaptadas a NC, no su modelo de trabajo:

- Expo ~57, React Native, TypeScript, expo-router
- NativeWind, expo-sqlite, expo-camera, expo-local-authentication
- $0 MXN, sin servicios de paga

## Estado

Plan inicial solamente. El plan completo está en
[`docs/plan-apk-nc-operativo.md`](docs/plan-apk-nc-operativo.md).
La fase 0 es el esqueleto: Expo + TypeScript + NativeWind, pestañas,
SQLite vacío y login contra la PC por Wi-Fi.

## Reglas

Ver [`AGENTS.md`](AGENTS.md). Repo público: nada de claves, tokens ni
datos reales de clientas en el código ni en Git.
