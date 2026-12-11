# Certificado HTTPS de NC: autoridad local y APK

La app solo se conecta a Office 8-Bit (ROCKET) por HTTPS y solo confía en una **autoridad de
certificación local dedicada a NC**. No hace falta instalar certificados a mano en los celulares,
y la app no acepta los certificados que alguien instale en el teléfono.

| Archivo | Qué es | Dónde vive |
|---|---|---|
| `nc-ca-clave.pem` | Clave privada de la autoridad. **Secreta.** | Carpeta fuera de Git y un respaldo en USB |
| `nc-ca.pem` | Certificado público de la autoridad | Se mete en la APK al compilar |
| `servidor-clave.pem` | Clave privada de ROCKET. **Secreta.** | Solo en ROCKET |
| `servidor.pem` | Certificado de ROCKET (1 año) | Solo en ROCKET |

Ninguno se sube a GitHub: `.gitignore` excluye `*.pem` y el script se niega a escribir dentro de
un repositorio.

## Qué revisa el celular

- **Quién firmó:** para la dirección de ROCKET solo vale la autoridad de NC (`@raw/nc_ca`). No se
  aceptan las autoridades del sistema ni las que instale el usuario.
- **Que sea ROCKET:** el certificado debe traer la IP o el nombre exacto (`subjectAltName`).
  Android lo comprueba siempre: no se desactiva.
- **Sin HTTP:** el tráfico sin cifrar está prohibido. La versión de desarrollo solo permite HTTP
  hacia la misma máquina (Metro); la versión que se instala, no.
- **Bloqueo:** la app sigue pidiendo huella, patrón o PIN del celular al abrir y al volver.

Lo arma `plugins/withNcCertificate.js` al generar la APK. Herramientas: solo `openssl` (Git Bash
en Windows). Gratis.

## Primera vez (en ROCKET, en Git Bash)

1. Fija la IP de ROCKET en el módem (reserva DHCP). La APK queda ligada a esa dirección.
2. Crea la autoridad **una sola vez**, en una carpeta fuera de cualquier repositorio:
   ```
   scripts/certificados/nc-certificados.sh autoridad /d/NC-certificados
   ```
3. Firma el certificado de ROCKET con la IP exacta:
   ```
   scripts/certificados/nc-certificados.sh servidor /d/NC-certificados 192.168.1.50
   ```
4. Arranca Office 8-Bit con ese certificado (no se cambia el servidor, solo los archivos):
   ```
   python server.py --nc-origen 'https://192.168.1.50:8443' --nc-ip '192.168.1.50' --nc-cert 'D:\NC-certificados\servidor.pem' --nc-clave 'D:\NC-certificados\servidor-clave.pem'
   ```
5. Respalda `nc-ca-clave.pem` en una USB que guardes aparte. Sin ella no se puede renovar.

## Compilar la APK

En la misma terminal donde compilas (PowerShell):

```
$env:NC_CA_CERT="D:\NC-certificados\nc-ca.pem"
$env:NC_SERVER_HOST="192.168.1.50"
$env:NC_FIRMA="D:\NC-certificados\firma.properties"
npx expo prebuild --platform android
npx expo run:android --variant release
```

Si falta alguna variable, la compilación se detiene con un mensaje claro. Si `NC_CA_CERT` trae una
clave privada por error, también se detiene.

## Llave de firma de la APK

La APK se firma con la llave propia de NC (`D:\NC-certificados\nc-firma.p12`, creada el
11 dic 2026, vale hasta 2054). Su contraseña está en `firma.properties`, en la misma carpeta.
Solo el usuario `pc`, el sistema y los administradores pueden leer esa carpeta.

- Respalda `nc-firma.p12` y `firma.properties` en la misma USB que `nc-ca-clave.pem`.
- Si se pierde la llave, el celular no acepta la APK nueva como actualización: hay que
  sincronizar, desinstalar e instalar de nuevo (los datos están en la PC).
- Si se filtró, crea otra y reinstala igual: con la llave alguien podría hacer una APK falsa
  que el celular aceptaría como actualización.
- Para comprobar con qué llave quedó firmada una APK:
  `apksigner verify --print-certs app-release.apk` debe decir `CN=Nancy Couture`.

## Prueba en el Motorola

| Prueba | Cómo | Debe pasar |
|---|---|---|
| Certificado correcto | Servidor con `servidor.pem` | Inicia sesión |
| Otra autoridad | `nc-certificados.sh autoridad /d/prueba-ajena`, luego `servidor /d/prueba-ajena 192.168.1.50`, y arranca el servidor con esos archivos | No conecta ("No se pudo conectar con la PC…") |
| Otra dirección | Copia `nc-ca.pem` y `nc-ca-clave.pem` a `/d/prueba-otra-ip`, emite `servidor /d/prueba-otra-ip 192.168.1.77` y arranca con esos | No conecta |
| Renovación | `nc-certificados.sh servidor /d/NC-certificados 192.168.1.50` otra vez y reinicia el servidor | Sigue conectando sin reinstalar la APK |

Las mismas cuatro pruebas corren solas en `tests/certificados.test.ts`, con una conexión HTTPS real
en la computadora.

## Renovar el certificado de ROCKET (cada año)

Antes de que venza:

1. `scripts/certificados/nc-certificados.sh servidor /d/NC-certificados 192.168.1.50`
2. Reinicia Office 8-Bit.

La misma autoridad y la misma dirección: los celulares no necesitan una APK nueva.

Para ver cuándo vence: `openssl x509 -in /d/NC-certificados/servidor.pem -noout -enddate`.

## Si cambia la IP de ROCKET

La APK confía solo en esa dirección. Emite el certificado para la nueva dirección, cambia
`NC_SERVER_HOST`, vuelve a compilar e instala la APK en los celulares.

## Reemplazar la autoridad (se perdió o se filtró la clave, o se acerca a sus 10 años)

1. Crea la nueva autoridad en otra carpeta: `nc-certificados.sh autoridad /d/NC-certificados-2`.
2. Une los dos certificados públicos en un archivo:
   `cat /d/NC-certificados/nc-ca.pem /d/NC-certificados-2/nc-ca.pem > /d/nc-ca-transicion.pem`
3. Compila con `NC_CA_CERT` apuntando a ese archivo e instala esa APK en todos los celulares
   (confía en la vieja y en la nueva).
4. Emite el certificado de ROCKET con la nueva autoridad y reinicia el servidor.
5. Cuando todos los celulares tengan la APK de transición, compila otra vez solo con la nueva.

**Si la clave se filtró**, sáltate la transición: compila solo con la nueva autoridad y
reinstala la APK en todos los celulares de inmediato. La vieja deja de valer en cuanto la APK
nueva esté instalada.
