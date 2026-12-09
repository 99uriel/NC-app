# Especificación completa de NC Operativo — para Claude

Este documento es AUTOCONTENIDO. Claude NO necesita abrir el repo
office-8-bit. Todo lo que necesita saber para migrar NC Operativo a
la APK nativa está aquí. Si algo no está aquí, pregúntale a Uriel
antes de inventarlo.

Fuente original: office-8-bit, main fc0a83b, 107 pruebas, NC Operativo
V1.0. App destino: NC-app, "Nancy Couture", Expo ~57, React Native,
TypeScript, NativeWind, expo-sqlite, expo-camera, expo-local-authentication.

## 1. Qué se migra

Todo NC Operativo, nada más. No se migra el mapa, el showroom, los
tableros de Marketing ni LAFRA. Eso sigue en Windows.

Pantallas (rutas web originales, a replicar en nativo):
- Inicio `/operativo` — entregas de hoy, mañana y atrasadas
- Nuevo pedido `ventas/nueva` — clienta, medidas, servicios, anticipo
- Pedidos `pedidos` — buscar por folio, nombre o teléfono; filtros
  Recibido / En costura / Listo / Entregado
- Detalle `pedidos/:id` — avance, servicios, cobros, movimientos
- Escanear `escanear` — QR del ticket abre el pedido
- Entrega `entregas/:id` — entrega y cobro
- Agenda `agenda` — por día
- Ventas `ventas` — ventas del día y corte de cobros
- Reportes `ventas/reportes` — por periodo: día, semana, mes o fechas
- Saldos `ventas/saldos` — saldos pendientes por clienta
- Servicios `servicios` — producción y trabajos asignados
- Notificaciones `notificaciones`
- Perfil `perfil` — ubicaciones, servicios, usuarios, contraseña
- Admin `admin` y Bitácora `admin/bitacora`
- Listos `listos` — pantalla del mostrador, se actualiza sola

## 2. Reglas de negocio que no se negocian

- Importes en centavos MXN. Total del pedido > 0.
- Zona America/Monterrey para agenda, día de ventas y corte.
- Estados del pedido: pending (Recibido), work (En costura),
  ironing (Planchado), review (Revisión), ready (Listo),
  delivered (Entregado), cancelled (Cancelado).
- Para pasar a revisión o listo, todos los servicios deben estar
  completados. Para listo, primero revisión, y confirmar la ubicación
  física de todas las prendas.
- Entrega ordinaria: estado listo, saldo liquidado y ubicación
  confirmada. Excepción: permiso deliveries.override + motivo
  obligatorio. La entrega abarca el folio completo.
- Cobros: métodos cash (efectivo) y transfer (transferencia);
  tipos complete, advance, partial, settlement. Una liquidación
  posterior suma en el día del cobro y conserva la fecha de la venta.
- Cobros revertidos dejan de descontarse del saldo, con motivo y
  auditoría. Un pedido entregado con saldo sigue en saldos.
- Pedidos cancelados quedan fuera de reportes y saldos.
- Cada alta de pedido, cobro o salida se guarda en una transacción.
- Idempotencia: pedidos, cobros y gastos llevan request_key único
  (16-128 caracteres) y request_hash. Reintentar con la misma clave
  no duplica.
- Versión optimista: los cambios de pedido llevan version; si no
  coincide, no se guarda.
- Ticket: QR con identificador opaco, requiere sesión para consultar
  el pedido. El ticket conserva su importe al emitirlo. Se descarga
  como PNG y se puede compartir por WhatsApp.
- WhatsApp: recordar entrega, avisar pedido listo, recordar saldo.
  Se abre el mensaje preparado para revisarlo antes de enviarlo.
- Modo demo: base temporal, aviso DEMO visible, se descarta al cerrar.
  Nunca se mezcla con datos reales.
- Respaldo: copiar la base SQLite y probar inicio de sesión, un folio
  y totales del día antes de usar una copia.

## 3. Roles y permisos

Roles: admin = Administración, nancy = Dirección operativa,
planchado = Planchado, sin_acceso = Sin funciones asignadas.

- admin: todos los permisos.
- nancy: todos menos office.admin, users.manage y reports.read.
- planchado: solo orders.read, services.complete, agenda.read y
  notifications.read.
- sin_acceso: ninguno.

Permisos: office.admin, users.manage, orders.read, orders.create,
orders.change, orders.schedule, orders.cancel, prices.authorize,
clients.search, clients.create, clients.update, services.complete,
services.assign, settings.manage, locations.move, payments.create,
payments.reverse, deliveries.confirm, deliveries.override,
tickets.issue, agenda.read, sales.read, cash.close,
expenses.manage, notifications.read, reports.read.
users.manage y office.admin no se delegan: los conserva Uriel.

Contraseña mínima 12 caracteres. Sesión 12 horas. La primera cuenta
administradora se crea en la PC, nunca en la APK.

## 4. API del servidor de la PC (contrato, no se cambia)

Base: `/api/operativo/` y demo `/api/operativo-demo/`.
Servidor local en la PC, por Wi-Fi privado, por HTTPS, por ejemplo
`https://192.168.1.50:8443`. La PC debe estar encendida.
Autenticación por sesión (cookie HttpOnly, SameSite=Strict) y CSRF
con cabecera X-NC-CSRF en escrituras. Errores: 400 datos inválidos,
401 iniciar sesión, 403 sin permiso / origen distinto, 404 no
encontrado, 409 conflicto (versión, estado o clave duplicada),
429 demasiados intentos, 503 base ocupada.

Endpoints:
- POST setup / login, GET me, POST logout
- GET home, GET config, GET clients/search?q=
- GET/POST orders, GET ready, GET agenda, GET sales, GET sales/balances,
  POST sales/expenses, GET sales/period, GET sales/period.xlsx
- GET admin, GET audit?page=, GET services, GET notifications,
  POST cash, POST qr, GET/POST users, POST locations, POST catalog,
  POST preferences, POST password
- Recursos: GET orders/:id, POST orders/:id/status|unit|schedule|
  payment|move|delivery|cancel|reverse|tickets,
  GET/POST clients/:id, GET/POST clients/:id/measurements,
  POST users/:id, POST locations/:id, POST catalog/:id,
  POST notifications/:id/read

Reportes: periodo cuenta pedidos registrados y suma importes en MXN,
cancelados fuera. Gastos agrupados por categoría. Ganancia del
periodo = ventas contratadas − gastos en esas fechas. Excel con
totales y desglose diario.

## 5. Esquema SQLite (copia exacta, no se cambia)

```sql
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin','nancy','planchado','sin_acceso')),
    overrides TEXT NOT NULL DEFAULT '{}',
    notices INTEGER NOT NULL DEFAULT 1 CHECK (notices IN (0,1)),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf TEXT NOT NULL,
    expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS clients (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    name_normalized TEXT NOT NULL,
    phone TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL DEFAULT 'NC OPERATIVO',
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS clients_phone ON clients(phone);
CREATE TABLE IF NOT EXISTS client_measurements (
    client_id INTEGER PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
    measurements TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS locations (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE COLLATE NOCASE,
    label TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('pending','ready','other')),
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS catalog (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL REFERENCES clients(id),
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    due_at TEXT NOT NULL,
    due_local TEXT NOT NULL,
    total_minor INTEGER NOT NULL CHECK (total_minor > 0),
    state TEXT NOT NULL CHECK (state IN ('pending','work','ironing','review','ready','delivered','cancelled')),
    version INTEGER NOT NULL DEFAULT 1,
    notes TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'NC OPERATIVO',
    request_key TEXT NOT NULL UNIQUE,
    request_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_due ON orders(state, due_at);
CREATE TABLE IF NOT EXISTS order_measurements (
    order_id INTEGER PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
    measurements TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    catalog_id INTEGER REFERENCES catalog(id),
    description TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_minor INTEGER NOT NULL CHECK (unit_minor >= 0),
    notes TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS garments (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    label TEXT NOT NULL,
    location_id INTEGER REFERENCES locations(id),
    delivered_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS service_units (
    id INTEGER PRIMARY KEY,
    item_id INTEGER NOT NULL REFERENCES order_items(id),
    garment_id INTEGER REFERENCES garments(id),
    assigned_to INTEGER REFERENCES users(id),
    started_at TEXT,
    completed_at TEXT,
    completed_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS units_assignment ON service_units(assigned_to);
CREATE TABLE IF NOT EXISTS movements (
    id INTEGER PRIMARY KEY,
    garment_id INTEGER NOT NULL REFERENCES garments(id),
    from_id INTEGER REFERENCES locations(id),
    to_id INTEGER REFERENCES locations(id),
    event TEXT NOT NULL CHECK (event IN ('receive','move','deliver')),
    occurred_at TEXT NOT NULL,
    actor_id INTEGER NOT NULL REFERENCES users(id),
    reason TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    method TEXT NOT NULL CHECK (method IN ('cash','transfer')),
    kind TEXT NOT NULL CHECK (kind IN ('complete','advance','partial','settlement')),
    received_at TEXT NOT NULL,
    received_by INTEGER NOT NULL REFERENCES users(id),
    reference TEXT NOT NULL DEFAULT '',
    reversed_at TEXT,
    reversed_by INTEGER REFERENCES users(id),
    reverse_reason TEXT,
    request_key TEXT NOT NULL UNIQUE,
    request_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payments_received ON payments(received_at);
CREATE TABLE IF NOT EXISTS deliveries (
    order_id INTEGER PRIMARY KEY REFERENCES orders(id),
    delivered_at TEXT NOT NULL,
    actor_id INTEGER NOT NULL REFERENCES users(id),
    override_reason TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tickets (
    id TEXT PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    version INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('order','payment')),
    issued_at TEXT NOT NULL,
    issued_by INTEGER NOT NULL REFERENCES users(id),
    snapshot TEXT NOT NULL,
    UNIQUE (order_id, version)
);
CREATE TABLE IF NOT EXISTS notices (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    order_id INTEGER NOT NULL REFERENCES orders(id),
    kind TEXT NOT NULL CHECK (kind IN ('late','today','tomorrow')),
    due_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    read_at TEXT,
    resolved_at TEXT,
    UNIQUE(user_id, order_id, kind, due_at)
);
CREATE TABLE IF NOT EXISTS cash_closures (
    business_day TEXT PRIMARY KEY,
    actor_id INTEGER NOT NULL REFERENCES users(id),
    expected_minor INTEGER NOT NULL,
    counted_minor INTEGER NOT NULL,
    transfer_minor INTEGER NOT NULL,
    notes TEXT NOT NULL,
    closed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY,
    category TEXT NOT NULL,
    expense_date TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    request_key TEXT NOT NULL UNIQUE,
    request_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS expenses_date ON expenses(expense_date);
CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY,
    actor_id INTEGER NOT NULL REFERENCES users(id),
    occurred_at TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    detail TEXT NOT NULL
);
```

## 6. Guía original de NC Operativo (copia exacta)

# NC Operativo V1.0

NC Operativo se abre en la oficina virtual de Nancy Couture. En **Operativo**, pulsa **NC Operativo**. El acceso **Recepción → Ventas y clientes** abre la consulta administrativa de la misma información. Los tableros, las escenas y Marketing conservan sus rutas de trabajo.

## Primera apertura

1. En la PC, abre `Escritorio/office_8-bit.exe` o ejecuta `python server.py` en la raíz y abre `http://127.0.0.1:8080/operativo`.
2. Crea la primera cuenta administradora con un usuario y una contraseña de 12 caracteres o más. Esta cuenta puede abrir NC Admin y gestionar los permisos.
3. En **Perfil → Ubicaciones y servicios**, da de alta los lugares físicos del taller y los servicios que quieras sugerir. En **Usuarios y permisos**, crea las cuentas operativas y revisa los permisos de cada persona. Planchado consulta los trabajos asignados a su cuenta.
4. Registra el pedido desde **Nuevo pedido**. Usa su folio para revisar el avance, confirmar revisión y ubicación, registrar cobros y entregar. Una liquidación posterior suma en el día del cobro y conserva la fecha de la venta original.

La primera apertura crea `Datos NC/nancy.sqlite3`. SQLite aplica la migración inicial del esquema y activa las claves foráneas. La carpeta se encuentra excluida de Git. Los tableros anteriores siguen usando sus archivos de estado JSON. Si existe histórico manual, se concilia con sus folios antes de incorporarlo.

El servidor usa `America/Monterrey` para la agenda, el día de ventas y el corte. Puedes indicar otra zona IANA antes de empezar a registrar pedidos.

```powershell
$env:NC_OPERATIVO_TIMEZONE = 'America/Monterrey'
python server.py
```

Si Python para Windows carece de la zona configurada, instala el paquete gratuito `tzdata` con `python -m pip install tzdata` en el mismo Python que inicia la oficina.

## Practicar en modo demo

Pulsa **Modo demo** desde Inicio o al entrar a NC Operativo. El aviso **DEMO** permanece visible. Puedes usar los pedidos, clientas y medidas de ejemplo y registrar movimientos de práctica. **Salir de demo** vuelve a tus datos de trabajo y conserva tu sesión habitual si sigue vigente. Los cambios de práctica viven en una base temporal y se descartan al cerrar el servidor de la oficina.

## Acceso desde el celular

Primero crea la cuenta administradora en la PC. Para usar la cámara en un celular, el equipo debe poder llegar a la PC por una red privada y confiar en el certificado HTTPS. El servidor necesita un certificado para el nombre o la IP que se usará en el navegador y su clave privada. Conserva la clave fuera del repositorio.

Ejemplo con una IP privada y rutas ilustrativas, después de preparar y confiar en el certificado.

```powershell
python server.py --nc-origen 'https://192.168.1.50:8443' --nc-ip '192.168.1.50' --nc-cert 'D:\Certificados\oficina-cert.pem' --nc-clave 'D:\Certificados\oficina-clave.pem'
```

En el celular, abre la ruta `/operativo` de ese origen. La cámara y la linterna necesitan permisos y hardware compatibles. La galería y la búsqueda por folio también llevan al pedido. La app incluye un manifiesto y un aviso de desconexión sin guardar fichas en caché. Los avisos internos se generan al consultar Inicio o Notificaciones. La PC y el servidor deben estar encendidos.

## Medidas de la clienta

En **Nuevo pedido**, puedes capturar las medidas al registrar una clienta nueva. Escribe el nombre de cada medida y la unidad que usa el taller, por ejemplo, «Cintura 72 cm». Si la clienta ya existe, selecciónala en las sugerencias por nombre o teléfono para traer las medidas de su ficha. Si necesitas actualizarlas, usa **Guardar medidas en la ficha** antes de registrar el pedido.

Cada pedido guarda una copia de las medidas vigentes al crearlo. Los cambios posteriores en la ficha se aplican a pedidos futuros. Desde **Ventas y clientes** también puedes consultar y editar la ficha con los permisos correspondientes.

## Entregas al abrir

Al iniciar NC Operativo, **Inicio** muestra las entregas de hoy, de mañana y las atrasadas. Pulsa un conteo para abrir sus pedidos. Las atrasadas son las pendientes de entrega cuya fecha ya pasó, según el día del taller. Los pedidos entregados o cancelados quedan fuera del recordatorio.

## Etapas de producción

En **Pedidos**, filtra por **Recibido**, **En costura**, **Listo** o **Entregado**. El detalle del pedido y la agenda muestran la etapa vigente. **En costura** también agrupa los pasos de planchado y revisión. Los atrasos se señalan junto a la etapa.

Desde el detalle de un pedido recibido, pulsa **Empezar costura**. Para marcarlo listo, termina los servicios, confirma la revisión y valida la ubicación física. Desde **Entrega y cobro**, registra la salida cuando se cumplan los requisitos de entrega.

## Pantalla del mostrador

Desde **Inicio**, abre **Listos para recoger** para mostrar los folios y nombres de los pedidos listos. La pantalla se actualiza mientras está abierta. Un pedido desaparece al registrar su entrega. Puedes dejarla abierta en una pantalla del mostrador con una cuenta autorizada para consultar esos pedidos.

## Uso de cobros y tickets

- **Corte de cobros.** Registra el efectivo contado y separa las transferencias. Los egresos y el fondo de caja requieren su propio registro para calcular un arqueo completo.
- **Entrega.** La salida ordinaria requiere revisión, ubicación de las prendas y saldo liquidado. Una excepción exige permiso y motivo. La entrega abarca el folio completo.
- **Ticket.** Se descarga como PNG. El QR contiene un identificador opaco y requiere iniciar sesión para consultar el pedido. Confirma el destinatario antes de compartir. En equipos compatibles puedes compartir el archivo. En los demás, descárgalo y adjúntalo en la conversación de WhatsApp.
- **WhatsApp.** En el detalle de un pedido abierto, despliega **WhatsApp**. Puedes recordar la entrega, avisar cuando el pedido esté listo o recordar el saldo pendiente. WhatsApp abre el mensaje preparado para que puedas revisarlo y enviarlo. [Ayuda de WhatsApp](https://faq.whatsapp.com/5913398998672934/?locale=es_LA)
- **Historial.** El ticket conserva su importe al momento de emitirlo. El detalle del pedido muestra los movimientos y el saldo vigentes. Los cobros se revierten mediante movimientos auditados.

## Reportes de ventas

Desde **Ventas del día**, abre **Reportes por periodo**. Puedes consultar el día, la semana de lunes a domingo, el mes o dos fechas a elegir. El reporte cuenta los pedidos registrados en el periodo y suma sus importes en MXN. Los cancelados quedan fuera. La gráfica carga con el servidor local y **Descargar Excel** descarga el mismo rango con los totales y el desglose diario.

## Gastos del taller

En **Reportes por periodo**, abre **Registrar gasto** y captura su categoría, fecha y monto. En el mismo reporte se muestran los gastos agrupados por categoría. La ganancia del periodo se calcula con las ventas contratadas menos los gastos registrados en esas fechas. El Excel incluye los importes del reporte.

## Saldos por clienta

Desde **Ventas del día**, abre **Saldos pendientes**. Cada ficha agrupa los pedidos con saldo y permite consultar el folio y el importe pendiente de cada uno. Un pedido entregado con saldo sigue apareciendo hasta que se liquide. Los pedidos cancelados quedan fuera y los cobros revertidos dejan de descontarse del saldo.

## Bitácora de pedidos

En **Ventas y clientes**, abre **Bitácora** con una cuenta autorizada para consultar reportes administrativos. El registro muestra cuándo y quién dio de alta un pedido, cambió su etapa o registró un cobro, junto con el folio. Los movimientos más recientes aparecen primero.

## Datos y rutas

| Dato | Fuente que comparten Operativo y Admin |
| --- | --- |
| Clientes y pedidos | `clients`, `orders` y `order_items`, vinculados por cliente y folio |
| Trabajo y custodia | `service_units`, `garments`, `locations` y `movements` |
| Cobros y caja | `payments` y `cash_closures`; ventas por alta y cobros por fecha efectiva |
| Entrega, comprobante y aviso | `deliveries`, `tickets` y `notices` |
| Accesos y trazabilidad | `users`, `sessions` y `audit` |

Las vistas están bajo `/operativo`. Sus rutas son `ventas/nueva`, `pedidos`, `pedidos/:id`, `escanear`, `entregas/:id`, `agenda`, `ventas`, `servicios`, `notificaciones`, `perfil` y `admin`. La API de la misma aplicación está en `/api/operativo/`. Valida la sesión, el permiso y el estado del pedido en el servidor. Guarda en una transacción cada alta de pedido, cobro o salida. Los importes se expresan en centavos MXN.

## Respaldo y restauración

Para respaldar la instalación completa, cierra el ejecutable y cualquier servidor de la oficina. Copia el código, `Datos NC/` y los archivos y carpetas de datos locales enumerados en `.gitignore` a una carpeta privada fuera del repositorio. Conserva la copia anterior hasta comprobar la nueva.

Restaura primero a otra carpeta y prueba inicio de sesión, consulta de un folio y totales del día. Confirma la integridad de SQLite antes de usar la copia en producción. La prueba automatizada crea y valida un respaldo SQLite de un pedido ficticio.

## Validación y registro de cambios

```powershell
python -B -m unittest discover -s tests -v
```

V1.0 incorpora el registro transaccional con anticipo y saldos, búsqueda de clientes, gestión de prendas y servicios, agenda, avisos en la oficina, ticket con QR, entrega, corte de cobros, perfil con permisos y consulta administrativa. Los controles de la referencia que simulaban acciones se sustituyeron por operaciones del servidor.

Bibliotecas QR incluidas localmente: `qrcode-generator` 2.0.4 y `jsQR` 1.4.0. Sus licencias están en `web/operativo/vendor/`. El navegador carga esos archivos desde la misma oficina.


## 7. Herramientas y orden de trabajo

Expo ~57, React Native 0.86.3, TypeScript, expo-router, NativeWind
4.2.7, expo-sqlite, expo-camera, expo-local-authentication,
expo-file-system. Referencia técnica, no de negocio: Onenie-Control
v0.2.0. No copiar su importador Excel/XML ni su lector CFDI, ni su
inventario físico, ni su flujo de cuentas por pagar.

Fases: 0 esqueleto, 1 lectura, 2 escritura offline, 3 dinero,
4 cámara, 5 reportes, 6 cierre. Una fase, una rama
(`estructura/<tema>`), un PR en borrador. Pruebas: `tsc --noEmit`,
`expo lint`, sincronización con base temporal y datos ficticios,
prueba física en Motorola (Wi-Fi local, sin internet, sin Wi-Fi,
y al volver). Nunca con datos reales sin respaldo.
