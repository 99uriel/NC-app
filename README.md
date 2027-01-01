# Nancy Couture

APK nativa para Nancy Couture — NC Operativo: pedidos, clientas y medidas,
cobros y anticipos, etapas de producción, agenda y entregas.

La PC de la oficina sigue siendo la fuente de verdad, con el servidor
local de [office-8-bit](https://github.com/99uriel/office-8-bit)
(`/api/operativo/`). Esta app guarda una copia local en el celular y
sincroniza cuando vuelve al Wi-Fi privado de la casa. Sin internet
también guarda, y luego sube los cambios.
En cada llamada le dice a la PC cuántos envíos tiene sin subir y cuántos
rechazó la PC (cabeceras `X-NC-Pendientes` y `X-NC-Revisar`, solo números):
la oficina lo muestra como «paquetes por subir del celular».

## Herramientas

Las mismas que Onenie Control, adaptadas a NC, no su modelo de trabajo:

- Expo ~57, React Native, TypeScript, expo-router
- NativeWind, expo-sqlite, expo-camera, expo-local-authentication
- $0 MXN, sin servicios de paga

## Estado

**Fase 0 (esqueleto)**: lista y subida a GitHub en `estructura/esqueleto`.

**Fase 1 (lectura)**: lista para revisión en la rama `estructura/lectura`.

- Inicio con las entregas de hoy por hora, atrasadas, tickets por mandar y meta de la semana
- Pedidos con búsqueda (cliente, teléfono o folio) y filtros; la lista carga sola al bajar
- Detalle del pedido: datos, avance, ubicación y, si el usuario puede verlo, importes
- Agenda por semana y por día
- Inicio, Pedidos, Agenda y Ventas se cambian deslizando o con la barra de abajo
- Las pestañas se ocultan si el usuario no tiene el permiso; el servidor lo valida igual
- Solo consulta, con la PC en línea (la Fase 2 agrega la copia local)

**Fase 2 (escribir y sin conexión)**: lista para revisión en `estructura/escritura-offline`: pedido nuevo, pendientes por enviar, sincronización automática y manual, lectura y entrada sin conexión. Falta probarla contra la PC. Ver [`docs/traspaso-claude-code.md`](docs/traspaso-claude-code.md).

El plan completo está en
[`docs/plan-apk-nc-operativo.md`](docs/plan-apk-nc-operativo.md).

## Comandos

```
npm install
npm run typecheck      # tsc --noEmit
npm run lint           # expo lint
npm test               # pruebas con datos ficticios, sin servidor
npm run test:contract  # contra el servidor real de office-8-bit (ver abajo)
npm start              # servidor de desarrollo
```

### Prueba de contrato

Comprueba que el cliente entiende las respuestas del servidor real, en modo demo y con una
cuenta de prueba en una base temporal. Nunca apuntarla a la PC con datos reales.

```
# en una copia de office-8-bit, con una base vacía:
python3 server.py
# en NC-app:
NC_CONTRACT_URL=http://127.0.0.1:8080 npm run test:contract
```

## Reglas

Ver [`AGENTS.md`](AGENTS.md). Repo público: nada de claves, tokens ni
datos reales de clientas en el código ni en Git.
