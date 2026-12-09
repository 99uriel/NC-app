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

**Fase 0 (esqueleto) lista para revisión**, en la rama `estructura/esqueleto`:

- Expo ~57 + TypeScript + NativeWind con el tema Couture Luxury
- Pestañas vacías: Inicio, Pedidos, Agenda, Ventas y Perfil
- SQLite del celular con el esquema de NC (19 tablas, sin datos)
- Inicio de sesión contra la PC por Wi-Fi (`/api/operativo/login`, `me`, `logout`)

El plan completo está en
[`docs/plan-apk-nc-operativo.md`](docs/plan-apk-nc-operativo.md).
Siguiente: fase 1, lectura (Inicio, Pedidos, detalle, Agenda, Listos).

## Comandos

```
npm install
npm run typecheck   # tsc --noEmit
npm run lint        # expo lint
npm test            # pruebas con datos ficticios
npm start           # servidor de desarrollo
```

## Reglas

Ver [`AGENTS.md`](AGENTS.md). Repo público: nada de claves, tokens ni
datos reales de clientas en el código ni en Git.
