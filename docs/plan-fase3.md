# Plan de la Fase 3: dinero (cobros, liquidación, entrega, corte y gastos)

Fecha: 10 dic 2026. Rama: `estructura/fase3-cobros`. **No se integra a `main` ni se usa con
datos reales hasta que Uriel revise la prueba en el Motorola.**

## Principios

- **Un solo registro: el de Office 8-Bit.** La APK no lleva una contabilidad propia: manda cada
  operación a las mismas rutas de `/api/operativo/` que usa la web, y la PC aplica sus reglas
  (`operativo_orders.py`, `operativo_reports.py`, `operativo_cash.py`). El servidor no se cambia.
- **Sin duplicados.** Toda operación de dinero con `request_key` se guarda en el celular *antes*
  de enviarse y se reintenta con el mismo cuerpo. La PC reconoce la clave y no crea otra.
- **Versión del pedido.** Cobros y entregas llevan la `version` que se vio al capturar. Si alguien
  cambió el pedido antes, la PC responde 409 y el celular lo deja para revisar, sin reintentar solo.
- **Las pantallas aprobadas no cambian.** Lo nuevo se abre con botones desde el detalle del pedido.
- Importes en centavos MXN; día de ventas y corte en America/Monterrey.

## 3.1 Cobros (abonos) — HECHO (rama `estructura/fase3-cobros`)

- Pantalla `app/cobro/[id].tsx`, botón "Registrar cobro" en el detalle si el usuario tiene
  `payments.create`, el pedido no está cancelado y tiene saldo.
- Ruta: `POST orders/:id/payment` con `{kind: "partial", method, amount_minor, reference, version,
  request_key}`. El anticipo al crear el pedido ya existía (Nuevo pedido); un cobro *después* del
  alta es, para la PC, un abono (`partial`).
- Reglas (iguales a `payment_values`): importe mayor a cero y menor al saldo; efectivo o
  transferencia; referencia opcional hasta 120 letras.
- El cobro se guarda en `local_meta` (`pending_payment:<pedido>`, tabla ya aprobada, sin cambio de
  esquema) y luego se envía. Respuestas:
  - **Confirmado:** se borra del celular y se actualiza la copia local del pedido.
  - **Sin conexión / PC ocupada:** queda "por confirmar". Cuenta en "N por enviar" y la
    sincronización lo reintenta cada minuto con el mismo cuerpo. Mientras tanto no se puede
    capturar otro cobro de ese pedido.
  - **Rechazado (4xx):** queda "por revisar" con el mensaje de la PC; se puede descartar.
- Pruebas: `tests/payment.test.ts` (reglas y sin duplicados con una PC falsa que copia las reglas
  de la real), `tests/screens-cobro.test.tsx` (pantalla) y un caso en `tests/contract.test.ts`
  contra la PC en modo demo.

### Prueba en el Motorola (datos ficticios, modo demo)

1. Crear un folio de $600 con "Paga al entregar" (en la PC o en la app).
2. En el Motorola, abrir el folio > Registrar cobro > $300 > Transferencia > Registrar.
3. Ver en la app y en la web de la PC: **un solo cobro de $300** y **saldo de $300**.
4. Corte de conexión: repetir con otro folio, apagar el Wi-Fi justo al tocar "Registrar". La app
   dice "por confirmar". Encender el Wi-Fi y esperar o jalar hacia abajo en Pendientes: sigue habiendo
   un solo cobro en la PC.

## 3.2 Liquidación — HECHO en `estructura/fase3-liquidacion`

- Misma ruta con `kind: "settlement"` y `amount_minor` igual al saldo exacto (la PC exige eso).
- En la pantalla de cobro: botón "Liquidar saldo" que llena el importe con el saldo. Si el
  importe es el saldo exacto se envía como liquidación; si es menor, como abono.
- Suma en el día del cobro y conserva la fecha de la venta (lo hace la PC).

## 3.3 Avance, listo y entrega — HECHO (29 dic 2026)

Todo está en el detalle del pedido (`app/pedido/[id].tsx`); qué botón ve cada quien lo decide
`src/orders/work.ts` con las mismas reglas que la PC, que siempre las vuelve a comprobar.

- **Ubicación** siempre a la vista, en dos grupos según su uso en la PC: Rack Recibido y
  Rack de pedidos listos. Un toque mueve todas las prendas del folio. Los lugares con letra y número
  («Recibido A1») se dibujan como cuadrícula, un renglón por letra; el acomodo se define en la PC.
- **Marcar terminado** cada servicio (`services.complete`). Reabrir pide además `orders.change`.
- **Aprobar revisión** cuando todos los servicios están terminados (`orders.change`).
- **Marcar listo:** con la revisión hecha, tocar un lugar del rack deja listo el pedido.
- **Entregar pedido:** listo, sin saldo y con ubicación. Pide confirmar. Si falta algo, dice qué, y
  quien tenga `deliveries.override` puede entregar con motivo.
- **Solo en línea, menos la entrega.** La PC no les pone `request_key` y piden la versión del pedido. Si
  se corta la conexión, la app vuelve a leer el pedido.
- **Entregar sin conexión** (1 ene 2027, `src/sync/deliveries.ts`): la entrega se guarda en `local_meta` y se
  manda al volver, después de los cobros. El cobro sube la versión del pedido, así que la entrega que espera
  detrás toma la nueva: se puede liquidar y entregar sin conexión. Repetir una entrega ya guardada no la
  duplica (comprobado en `tests/contract.test.ts`). Si la PC la rechaza, queda en «por revisar».
  Quien no ve importes no entrega sin conexión, porque el celular no le puede avisar del saldo.
  Límites: la PC anota como hora de salida la hora en que le llega; hasta entonces el pedido sigue como
  «Listo» en las listas y en otros celulares.

## 3.4 Corte de caja — HECHO (rama `estructura/fase3-corte`)

La PC ya tiene el corte "a ciegas" (`operativo_cash.py`), que es lo que se necesita:

- **Las colaboradoras** (permiso `cash.close`) capturan el **efectivo contado** y detallan **cada
  gasto de caja con concepto y monto** (hasta 50), más observaciones. No ven cuánto debería haber.
  Ruta: `POST cash` con `{day, counted_minor, expenses: [{concept, amount_minor}], notes}`.
- La PC calcula lo esperado (fondo inicial + cobros en efectivo − retiros − gastos de caja). Si
  la diferencia es de $10 o menos queda "en revisión"; si no, "no cuadra" y se puede volver a
  contar, hasta 3 intentos.
- **Uriel valida el corte** (administración): `GET cash` muestra intentos y diferencias;
  `POST cash/approve` con `{day, attempt_id, expected_minor, reason}` (motivo obligatorio si la
  diferencia pasa de $10). `POST cash/configure` fija fondo inicial y retiros.
- `POST cash` **no lleva `request_key`**: reenviarlo podría gastar un intento. Por eso el corte se
  envía solo con conexión y, antes de reintentar, se lee el estado del día (`GET cash`).
- En la app: Ventas → "Corte de caja". Pide confirmación antes de enviar (hay 3 intentos). Si
  falla el envío, vuelve a leer el día: si la PC sí lo guardó, ya no deja enviarlo otra vez.
  Uriel (admin) ve fondo, cobros en efectivo, retiros, transferencias, lo esperado, cada intento
  con sus gastos y autoriza. El fondo inicial y los retiros se siguen ajustando en la PC.
- Nota: `docs/especificacion-completa-nc.md` solo describe `cash_closures`; la PC actual usa
  además `cash_days` y `cash_attempts`. Manda lo que dice el código de la PC.

## 3.5 Gastos del taller — HECHO (rama `estructura/fase3-gastos`)

- Ruta `POST sales/expenses` con `{category, date, amount_minor, request_key}`, permiso
  `expenses.manage`. Lleva `request_key`: va por la cola sin duplicar, igual que los cobros.
- Son los gastos del reporte por periodo (ganancia = ventas − gastos). Los gastos de caja del
  corte (3.4) se capturan dentro del corte, no aquí.
- En la app: Ventas → "Registrar gasto" (concepto, fecha con calendario hasta hoy, monto).
  Sin conexión queda "por confirmar" y se envía solo; reintentar no lo duplica.

## Orden de trabajo

1. 3.1 Cobros (hecho) → prueba en Motorola y revisión de Uriel.
2. 3.2 Liquidación (reutiliza 3.1).
3. 3.3 Avance, listo y entrega (hecho).
4. 3.4 Corte de caja (colaboradoras) y validación (Uriel).
5. 3.5 Gastos del taller.

Cada pieza en su propia rama `estructura/<tema>`, con pruebas de reglas, de pantalla y de
contrato en modo demo.

## Decisiones pendientes de Uriel

- Si los cobros y gastos sin conexión deben tener su propia tabla en el celular. Hoy van en
  `local_meta`, que basta para uno por pedido; una tabla aparte sería un cambio de esquema.
