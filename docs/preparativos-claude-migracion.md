> IMPORTANTE: Claude NO necesita abrir el repo office-8-bit.
> Todo lo que necesita saber está en este repo, en
>  (esquema, API, permisos,
> pantallas, reglas y guía completa). Ese documento es la fuente
> de verdad. Si algo no está ahí, pregúntale a Uriel.

# Preparativos para Claude — Migración de NC Operativo a APK nativa

## Para quién es este documento

Para Claude, que va a construir la migración. Lo prepararon Wannie
([MUSE]) y Uriel. Codex queda solo para integrar y verificar al final,
como decidió Uriel el 9 dic 2026.

## Qué quiere Uriel, en una línea

Todo lo que ya teníamos en NC Operativo, pero ahora en una APK nativa,
sin depender de navegadores. Mantener todo el esquema y la interfaz.
Solo migrarlo.

## Qué se migra (todo NC Operativo, nada más)

Fuente de verdad: `99uriel/office-8-bit`, rama `main`, commit
`fc0a83b`, 107 pruebas. Lee antes de escribir código:

- `docs/operativo.md` — guía completa de NC Operativo V1.0
- `operativo/operativo_schema.sql` — esquema SQLite, no se cambia
- `operativo/operativo_api.py` — API `/api/operativo/`, no se cambia
- `web/operativo/app.js`, `views.js`, `ticket.js`, `icons.js`,
  `styles.css`, `index.html` — interfaz que se replica en nativo

No se migra el mapa, el showroom, los tableros de Marketing ni LAFRA.
Eso sigue en Windows, en office-8-bit.

## Esquema que se mantiene tal cual

Tablas de `operativo_schema.sql`, con los mismos nombres, columnas y
reglas: `users`, `sessions`, `clients`, `client_measurements`,
`locations`, `catalog`, `orders`, `order_measurements`, `order_items`,
`garments`, `service_units`, `movements`, `payments`, `deliveries`,
`tickets`, `notices`, `cash_closures`, `expenses`, `audit`.

Importes en centavos MXN, zona America/Monterrey, permisos por usuario
y por rol, bitácora con folio, fecha, usuario y acción.

## Interfaz que se mantiene tal cual

Las mismas pantallas y flujos de la web, replicados con componentes
nativos de React Native, no con un WebView que cargue la web:

1. Inicio de sesión (la primera cuenta se crea en la PC, nunca en la APK)
2. Inicio: entregas de hoy, mañana y atrasadas
3. Nuevo pedido: clienta nueva o existente, medidas, servicios, anticipo
4. Pedidos: buscar por folio, nombre o teléfono; detalle por folio
5. Etapas: Recibido → En costura → Listo → Entregado
6. Escanear QR: abre el pedido por su folio
7. Entrega y cobro: cobro, liquidación, entrega, ticket con QR
8. Agenda por día
9. Ventas del día, saldos por clienta, reportes por periodo, gastos
   por categoría (ganancia = ventas − gastos)
10. Listos para recoger (pantalla del mostrador)
11. Servicios y producción, notificaciones, perfil, admin y bitácora
12. Modo demo, en base temporal, nunca mezclado con datos reales

Reglas que no se negocian: revisión y ubicación antes de marcar
listo, entrega solo con saldo liquidado o excepción con permiso y
motivo, anticipo y liquidación con fecha efectiva, ticket con
identificador opaco y sesión para consultarlo.

## Herramientas (las mismas que Onenie, adaptadas a NC)

- Expo ~57, React Native 0.86.3, TypeScript, expo-router
- NativeWind 4.2.7, expo-sqlite, expo-camera, expo-local-authentication
  (huella), expo-file-system
- Referencia técnica, no de negocio: `99uriel/Onenie-Control`, v0.2.0.
  No se copia su importador de Excel/XML ni su lector de CFDI, ni su
  inventario físico, ni su flujo de cuentas por pagar.
- $0 MXN, sin servicios de paga, sin nube obligatoria

## Sin depender de navegadores

- Nada de PWA, nada de WebView con la web de office-8-bit dentro.
- La APK es nativa: pantallas, cámara, huella y SQLite son del celular.
- El servidor de la PC se alcanza por Wi-Fi privado, por HTTPS, como
  en el PR #45 de office-8-bit. Sin internet de la casa también
  funciona, porque es red local.
- Offline: guardar en el SQLite del celular y marcarlo como pendiente
  de sincronizar. Al volver al Wi-Fi, subir en orden y descargar lo
  nuevo. Un conflicto no borra lo del servidor: se marca para
  revisarlo en la PC.
- Datos móviles desde la calle no entran en esta migración: la PC no
  se ve desde internet. Eso es otro proyecto, aparte.

## Orden de trabajo para Claude

1. Leer office-8-bit (`docs/operativo.md`, esquema, API y vistas) y
   este plan (`docs/plan-apk-nc-operativo.md`).
2. Fase 0: esqueleto Expo + TypeScript + NativeWind, pestañas,
   SQLite vacío con el esquema de NC, login contra la PC por Wi-Fi.
3. Fase 1: lectura — Inicio, Pedidos, detalle, Agenda, Listos.
4. Fase 2: escritura offline — Nuevo pedido con medidas y anticipo,
   cola de sincronización.
5. Fase 3: dinero — cobros, liquidación, entrega, corte, gastos.
6. Fase 4: cámara — escanear QR, ticket, compartir por WhatsApp.
7. Fase 5: reportes — saldos, periodo, Excel, bitácora, perfil/admin.
8. Fase 6: cierre — pruebas en Motorola, recorrido real recepción →
   entrega, respaldo y restauración.

Una fase, una rama (`estructura/<tema>`), un PR en borrador. El
proyecto debe quedar funcionando al final de cada fase.

## Pruebas que debe pasar cada fase

- `tsc --noEmit`, `expo lint`
- Pruebas de sincronización con base temporal y datos ficticios
- Prueba física en Motorola: Wi-Fi local, sin internet, sin Wi-Fi
  (guardar offline), y al volver (sincronizar)
- Nunca con datos reales de clientas ni con la base de producción
  sin respaldo

## Identificadores

- `[MUSE] Wannie (Muse)` — preparativos y revisión
- `[CLAUDE] Claude` — construcción de esta migración
- `[CODEX] Codex` — solo integrar y verificar al final
- `[GPT] ChatGPT`
- `[GEMINI] Gemini` — manual, por Uriel

## Preguntas que Claude debe hacerle a Uriel antes de empezar

- ¿La primera versión sale solo para el taller de Nancy, con un solo
  usuario administrador, o con varios usuarios y roles desde el día 1?
- ¿El ticket se comparte por WhatsApp desde la APK, como en la web,
  o solo se descarga como imagen?
