# Plan APK nativa NC Operativo

## Idea en una línea

Una APK nativa nueva para Nancy Couture, hecha con las mismas herramientas
que Onenie Control, pero con un modelo propio para NC. No se copia el
modelo de trabajo de Onenie: solo se reutiliza su pila técnica.

## Herramientas (las mismas que Onenie, v0.2.0)

- Expo ~57, React Native 0.86.3, TypeScript, expo-router
- NativeWind 4.2.7 + Tailwind, tema propio de NC (no el de Onenie)
- expo-sqlite para guardar en el celular sin conexión
- expo-camera para escanear QR de tickets y pedidos
- expo-local-authentication para huella / bloqueo de la app
- expo-file-system para ticket y respaldos locales
- $0 MXN: sin servicios de paga, sin nube obligatoria

## Lo que NO se copia de Onenie

- Importador de Excel / XML ni lector de CFDI
- Inventario físico ni escáner VIN
- Flujo de facturas, pólizas, órdenes de compra ni cierre mensual de
  cuentas por pagar
- Sus pantallas, sus tablas ni sus reglas de negocio

## Modelo propio de NC (espejo local del servidor de la PC)

La PC sigue siendo la fuente de verdad. La APK guarda una copia local
en SQLite y sincroniza cuando vuelve al Wi-Fi.

Tablas locales: usuarios y sesión, clientas, pedidos, servicios del
pedido, prendas, ubicaciones, cobros, corte de caja, entregas, tickets,
notificaciones y bitácora.

API que usa, la misma del servidor local (`/api/operativo/`):

- `me`, `login`, `logout`, `setup` (solo en la PC, nunca en la APK)
- `home`, `config`, `clients/search`
- `orders` (crear y buscar), `ready`, `agenda`
- `sales`, `sales/balances`, `sales/expenses`, `sales/period`
- `admin`, `audit`, `services`
- Recursos por folio: `orders/:id`, `orders/:id/payments`,
  `orders/:id/deliveries`, `orders/:id/stage` y equivalentes

Reglas que se respetan tal cual: anticipo y liquidación, revisión y
ubicación antes de marcar listo, entrega solo con saldo liquidado o
excepción con permiso y motivo, importes en centavos MXN, zona
America/Monterrey, permisos por usuario.

## Pantallas, en orden

1. Inicio de sesión + huella (la primera cuenta se crea en la PC)
2. Inicio: entregas de hoy, mañana y atrasadas
3. Nuevo pedido: clienta nueva o existente, medidas, servicios, anticipo
4. Pedidos: buscar por folio, nombre o teléfono; detalle y etapas
   Recibido → En costura → Listo → Entregado
5. Escanear QR: abre el pedido por su folio
6. Entrega y cobro: registrar cobro, liquidar, entregar, ticket
7. Agenda por día
8. Ventas del día, saldos por clienta, reportes por periodo y gastos
   por categoría (ganancia = ventas − gastos)
9. Listos para recoger (pantalla del mostrador)
10. Perfil, usuarios, bitácora y respaldos

## Offline / Wi-Fi / datos

- **Wi-Fi local (primero):** celular y PC en el mismo Wi-Fi privado,
  por HTTPS, como el PR #45. No necesita internet de la casa.
- **Offline:** la APK guarda pedidos, cobros y cambios en su SQLite
  y los marca como pendientes de sincronizar. Al volver al Wi-Fi,
  los sube en orden y descarga lo nuevo. Un cambio en conflicto no
  borra lo del servidor: se marca para revisarlo en la PC.
- **Datos móviles (después, aparte):** el celular con datos no ve la
  PC de la casa. Eso requiere túnel o nube con contraseña y
  certificado. No es parte de esta primera versión.
- El modo demo vive en una base temporal y nunca se mezcla con los
  datos reales, igual que en la web.

## Seguridad

- HTTPS en Wi-Fi privado, sesión con token y CSRF como en la web
- No guardar contraseñas en el celular; la huella solo desbloquea
  la sesión local
- Sin claves, tokens ni datos reales de clientas en el código ni en
  Git. El repo de la APK es público como office-8-bit.

## Fases

- **0. Esqueleto:** repo nuevo, Expo + TypeScript + NativeWind,
  pestañas, SQLite vacío, login contra la PC por Wi-Fi
- **1. Lectura:** Inicio, Pedidos, detalle, Agenda, Listos
- **2. Escritura offline:** Nuevo pedido con medidas y anticipo,
  cola de sincronización
- **3. Dinero:** cobros, liquidación, entrega, corte, gastos
- **4. Cámara:** escanear QR, ticket, compartir por WhatsApp
- **5. Reportes:** saldos, periodo, Excel, bitácora, perfil/admin
- **6. Cierre:** pruebas en Motorola, prueba real recepción →
  entrega, respaldo y restauración

## Pruebas

- `tsc --noEmit`, `expo lint`, pruebas de sincronización con base
  temporal y datos ficticios
- Prueba física en Motorola: Wi-Fi local, sin internet, sin Wi-Fi
  (guardar offline), y al volver (sincronizar)
- No se prueba con datos reales de clientas ni con la base de
  producción sin respaldo

## Decisión que falta de Uriel

- ¿La APK vive en un repo nuevo (`nc-operativo-app`) o dentro de
  office-8-bit? Recomendado: repo nuevo, para no mezclar el
  servidor Python/web con el proyecto React Native.
