# Guía de la prueba en ROCKET y el Motorola

Paso a paso para probar la Fase 3 en la PC y en el celular. Todo es gratis y usa **datos
inventados**: la prueba corre en una **copia** de Office 8-Bit, nunca en la base real.

Copia y pega los comandos tal cual. Donde dice `192.168.1.50`, pon la IP real de ROCKET
(paso 4). Si algo marca error, detente y mándale a Claude el texto completo del error.

Ya se probó en la nube con una copia de Office 8-Bit (servidor real, datos inventados):
prueba de contrato por HTTP y por HTTPS, 18 de 18; un certificado de otra autoridad se rechaza;
sin cifrar no responde. Lo que falta es lo que solo se puede hacer en la PC y en el Motorola.

## 0. Antes de empezar

- PC encendida, Motorola con su cable USB.
- En PowerShell revisa que respondan (si alguno falla, se instala primero; todos son gratis):
  ```
  git --version
  node -v
  python --version
  ```
- **Android Studio** (gratis, ~1 GB). Si no lo tienes: descárgalo de developer.android.com,
  instálalo con las opciones de siempre y ábrelo una vez para que baje el "Android SDK".
- En el Motorola, activa la **depuración USB**: Ajustes → Acerca del teléfono → toca 7 veces
  "Número de compilación" → regresa a Ajustes → Sistema → Opciones de desarrollador →
  "Depuración por USB".

## 1. Bajar la última versión de la app

En PowerShell, dentro de tu carpeta de NC-app:

```
git checkout main
git pull
npm ci
npx tsc --noEmit
npx jest
```

`npx jest` debe terminar sin fallos (unas 20 se saltan porque necesitan la PC; es normal).

Después revisa la PC de un jalón (solo lee, no instala nada):

```
powershell -ExecutionPolicy Bypass -File scripts\revisar-pc.ps1
```

Te dice en verde lo que está listo y en rojo lo que falta y cómo resolverlo.

## 2. Copia de prueba de Office 8-Bit (la base real no se toca)

1. **Cierra** Office 8-Bit si está abierto.
2. Baja una copia limpia de GitHub. No copies tu carpeta: llevaría datos y configuración reales.
   ```
   git clone https://github.com/99uriel/office-8-bit.git "D:\NC-prueba\office-8-bit"
   ```
3. Comprueba que **no** exista `D:\NC-prueba\office-8-bit\Datos NC`.

Desde aquí, todo el servidor de prueba corre en `D:\NC-prueba\office-8-bit`.

## 3. Prueba de contrato (por HTTP, en la misma PC)

Ventana A (servidor de prueba):

```
cd D:\NC-prueba\office-8-bit
python server.py
```

Ventana B (en la carpeta de NC-app):

```
$env:NC_CONTRACT_URL="http://127.0.0.1:8080"
npm run test:contract
```

No debe fallar ninguna. Esta prueba también crea en la copia la cuenta ficticia
`admin-prueba` con contraseña `contraseña-ficticia-123`, que usaremos en el celular.

Cierra el servidor de la ventana A con `Ctrl + C`.

> Se puede correr las veces que quieras: cada corrida usa sus propios datos inventados.

## 4. Certificado (en Git Bash)

1. Saca la IP de ROCKET: en PowerShell `ipconfig`, línea "Dirección IPv4" del adaptador de red
   que usas (ejemplo `192.168.1.50`). Resérvala en el módem (reserva DHCP) para que no cambie.
2. Abre **Git Bash** en la carpeta de NC-app y crea la autoridad (**solo una vez en la vida**):
   ```
   scripts/certificados/nc-certificados.sh autoridad /d/NC-certificados
   ```
3. Firma el certificado de ROCKET con su IP:
   ```
   scripts/certificados/nc-certificados.sh servidor /d/NC-certificados 192.168.1.50
   ```
4. Copia `D:\NC-certificados\nc-ca-clave.pem` a una USB que guardes aparte. Nunca a GitHub ni a
   WhatsApp ni al correo.

## 5. Servidor de prueba con HTTPS

**El puerto de la prueba es 8444, nunca 8443.** 8443 es el de la oficina real: el celular reconoce cada PC
por su dirección completa, y con la misma dirección no puede distinguir la copia de la real.

Ventana A:

```
cd D:\NC-prueba\office-8-bit
python server.py --nc-origen 'https://192.168.1.50:8444' --nc-ip '192.168.1.50' --nc-cert 'D:\NC-certificados\servidor.pem' --nc-clave 'D:\NC-certificados\servidor-clave.pem'
```

- Debe decir `Tablero Nancy Couture disponible en https://192.168.1.50:8444`.
- Si Windows pregunta por el firewall: permite **solo "Redes privadas"**. No marques "públicas".
- Con HTTPS la PC ya no deja crear la primera cuenta por la red: por eso se creó en el paso 3.

## 6. Armar la APK e instalarla (PowerShell, carpeta de NC-app)

Conecta el Motorola por USB y acepta "Permitir depuración USB" en el celular.

```
$env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"
$env:Path="$env:ANDROID_HOME\platform-tools;$env:Path"
adb devices
```

`adb devices` debe mostrar el Motorola como `device`. Luego:

```
$env:NC_CA_CERT="D:\NC-certificados\nc-ca.pem"
$env:NC_SERVER_HOST="192.168.1.50"
$env:NC_FIRMA="D:\NC-certificados\firma.properties"
npx expo prebuild --platform android
npx expo run:android --variant release
```

La primera vez tarda (baja herramientas). Al terminar, la app se abre sola en el Motorola.

- La carpeta `android` que se crea no se sube a GitHub (está excluida).
- `NC_FIRMA` firma la APK con la llave propia de NC (ver `docs/certificado-nc.md`). Si el celular tiene
  una versión con otra firma, Android no la actualiza: sincroniza, desinstala e instala de nuevo.

## 7. Pruebas en el Motorola (celular en el mismo wifi que ROCKET)

Solo con una APK armada después del 29 dic 2026 (la que guarda un archivo por PC). Con una anterior, un
pedido real sin subir podría irse a la copia. Sincroniza y cierra sesión antes de cambiar de dirección.

1. Dirección de la PC: `https://192.168.1.50:8444`. Usuario `admin-prueba`, contraseña
   `contraseña-ficticia-123`.
2. **Bloqueo:** al abrir y al volver a la app pide huella, patrón o PIN.

### Cobro (lo principal)

1. Botón **+** del centro (Nuevo pedido) con una clienta inventada ("Clienta Prueba", teléfono `5500000000`),
   total **$600**, pago **"Paga al entregar"**.
2. Abre el folio → **Registrar cobro** → importe `300`, **Transferencia** → guardar.
3. En el celular: pagado **$300**, saldo **$300**, **un solo** cobro en la lista.
4. **Reintento sin duplicar:** activa modo avión → registra otro cobro de `100` en efectivo →
   queda "por confirmar" → quita el modo avión → espera la sincronización → debe aparecer
   **una sola vez** (pagado $400, saldo $200).

### Pedido completo, de recepción a entrega

Antes, en la copia de prueba de la PC: Perfil → Ubicaciones y servicios → agrega un lugar con uso
"Pendientes" y otro con uso "Listos".

1. Abre el folio de prueba → toca su lugar en **Rack Recibido**.
2. **Marcar terminado** en cada servicio → **Aprobar revisión**.
3. Toca un lugar del **Rack de pedidos listos**: el pedido debe quedar "Listo".
4. Con saldo, la app debe decir cuánto falta cobrar y no dejar entregar sin motivo.
5. Liquida el saldo → **Entregar pedido** → confirma. Debe decir "Salida registrada".

### Entregar sin conexión

1. Con otro folio de prueba ya "Listo" y con saldo: modo avión → **Registrar cobro** → **Liquidar saldo** → guardar.
2. Regresa al folio → **Entregar pedido** → confirma. Debe decir "Entrega por confirmar con la PC".
3. En **Pendientes por enviar** debe aparecer "Entrega de NC-…" con "Por enviar".
4. Quita el modo avión → espera hasta un minuto: el folio debe decir "Salida registrada", saldo **$0** y **un solo** cobro.

### Deslizar entre secciones

1. Desliza de lado: Inicio → Pedidos → Agenda → Ventas y de regreso. La barra de abajo debe seguirte.
2. En Pedidos, desliza la fila de filtros; en Agenda, la tira de la semana. No deben cambiar de sección.
3. Toca tu inicial en la esquina de Inicio: se abre **Tu cuenta**. Ahí está **Cerrar sesión**.
4. En **Pendientes por enviar**, jala la lista hacia abajo: debe sincronizar.

### Estantes y chat de WhatsApp

1. Con una cuenta de Administración, abre un folio → **Agregar estante** → `A1` → **Guardar estante**.
   Debe aparecer en el rack; tócalo y la ubicación debe cambiar.
2. Crea un folio con **tu propio celular** → Ticket → **Abrir su chat de WhatsApp**: debe abrir ese chat
   con los datos escritos, sin mandarlos.
3. Regresa a la app → **Mandar imagen del ticket** → WhatsApp → el chat.

### Ticket sin conexión

1. Modo avión → **+** (Nuevo pedido) → guardar: debe abrir un **Comprobante provisional**, sin QR.
2. Quita el modo avión → espera: debe ofrecer **Ver ticket con QR** con su folio.
3. Regresa a **Inicio** sin mandarlo: debe avisar "Falta mandar 1 ticket con QR". Mándalo, contesta "Sí, ya
   se mandó" y el aviso debe quitarse.

### Certificado (las 4 de `docs/certificado-nc.md`)

| Prueba | Debe pasar |
|---|---|
| Certificado correcto (el de ahorita) | Inicia sesión |
| Otra autoridad | No conecta |
| Otra dirección | No conecta |
| Renovación (misma autoridad, mismo IP) | Sigue conectando sin reinstalar |

Para las de "no conecta", detén el servidor (`Ctrl + C`), arráncalo con los archivos de prueba
que indica `docs/certificado-nc.md` y, al terminar, **regresa** al certificado correcto.

### Opcional (si hay tiempo)

- Ventas → **Registrar gasto**: concepto, fecha y monto inventados.
- Ventas → **Corte de caja**: efectivo contado y un gasto de caja inventado.

## 8. Revisar del lado de la PC

1. Detén el servidor HTTPS (`Ctrl + C`) y arráncalo sin certificado:
   ```
   cd D:\NC-prueba\office-8-bit
   python server.py
   ```
2. Abre `http://127.0.0.1:8080/operativo` en la PC, entra con `admin-prueba` y busca el folio:
   deben verse los mismos cobros y el mismo saldo que en el celular.

## 9. Al terminar

- Cierra el servidor de prueba. Abre Office 8-Bit como siempre (el real no se tocó).
- En el celular cierra sesión y entra otra vez con la dirección real (puerto 8443).
- `D:\NC-prueba` se puede borrar cuando Claude haya revisado los resultados.
- Mándale a Claude: el resultado de cada paso (bien / mal) y el texto de cualquier error.

## Si algo falla

| Problema | Qué hacer |
|---|---|
| `adb devices` no muestra el celular | Revisa el cable (que sea de datos), acepta el aviso en el celular |
| La compilación falla por la ruta de la carpeta (`Filename longer than 260 characters`) | `subst` **no** sirve (Expo regresa a la ruta real). Crea una vista corta del mismo repo: `git worktree add --detach D:\nc HEAD`, luego en `D:\nc`: `npm ci` y repite el paso 6 ahí |
| `Espacio en disco insuficiente` y C: está lleno | Antes del paso 6: `$env:GRADLE_USER_HOME="D:\NC-gradle"; $env:TEMP="D:\NC-gradle\tmp"; $env:TMP=$env:TEMP` (crea la carpeta antes) |
| Java o Android Studio no están en `C:\Program Files` | En el paso 6 usa tu carpeta: `$env:JAVA_HOME` debe tener `bin\java.exe` (Java 17 o más nuevo) |
| Tu Office 8-Bit local está atrasado respecto a GitHub | Para la copia de prueba usa la versión de GitHub: en la carpeta de Office 8-Bit, `git fetch` y `git archive origin/main` (no toca tu carpeta ni `Datos NC`) |
| `curl` en Windows dice `revocation status is unknown` | Normal con una autoridad local: agrega `--ssl-no-revoke` |
| El celular "No se pudo conectar con la PC" con el certificado correcto | Mismo wifi; IP correcta; firewall con "Redes privadas" permitido; el servidor sigue abierto |
| `prebuild` dice que falta `NC_CA_CERT` o `NC_SERVER_HOST` | Vuelve a escribir las dos líneas `$env:` en la **misma** ventana |
