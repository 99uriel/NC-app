// Confianza HTTPS de la APK: solo la autoridad local de NC y solo para la dirección de Office 8-Bit.
// Se aplica al generar la APK (expo prebuild / run:android) con dos variables de entorno:
//   NC_CA_CERT      ruta al certificado PÚBLICO de la autoridad (nc-ca.pem), fuera del repo
//   NC_SERVER_HOST  IP privada o nombre exacto de ROCKET, el mismo del certificado
// Android sigue revisando la firma y que el certificado sea de esa dirección; no se acepta HTTP
// ni certificados instalados por el usuario. Ver docs/certificado-nc.md.
const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const RESOURCE = 'nc_ca';

function checkHost(host) {
  if (!/^(?:\d{1,3}(?:\.\d{1,3}){3}|[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)$/i.test(host || '')) {
    throw new Error('NC_SERVER_HOST debe ser la IP o el nombre de ROCKET, sin https:// ni puerto (ej. 192.168.1.50).');
  }
  return host.toLowerCase();
}

function checkCertificate(file) {
  if (!file || !fs.existsSync(file)) {
    throw new Error('NC_CA_CERT debe apuntar al certificado público de la autoridad de NC (nc-ca.pem).');
  }
  const pem = fs.readFileSync(file, 'utf8');
  if (/PRIVATE KEY/.test(pem)) throw new Error('NC_CA_CERT contiene una clave privada. Usa solo nc-ca.pem.');
  if (!/-----BEGIN CERTIFICATE-----/.test(pem)) throw new Error('NC_CA_CERT no es un certificado PEM.');
  return pem;
}

// `debug`: la versión de desarrollo también deja hablar por HTTP con Metro en la misma máquina.
function securityXml(host, debug = false) {
  const devServer = debug
    ? `
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">localhost</domain>
        <domain includeSubdomains="false">10.0.2.2</domain>
        <domain includeSubdomains="false">127.0.0.1</domain>
    </domain-config>`
    : '';
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Generado por plugins/withNcCertificate.js. No editar a mano. -->
<network-security-config>
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>
    <domain-config cleartextTrafficPermitted="false">
        <domain includeSubdomains="false">${host}</domain>
        <trust-anchors>
            <certificates src="@raw/${RESOURCE}" />
        </trust-anchors>
    </domain-config>${devServer}
</network-security-config>
`;
}

function writeFiles(androidRoot, pem, host) {
  const main = path.join(androidRoot, 'app', 'src', 'main', 'res');
  const debug = path.join(androidRoot, 'app', 'src', 'debug', 'res', 'xml');
  fs.mkdirSync(path.join(main, 'raw'), { recursive: true });
  fs.mkdirSync(path.join(main, 'xml'), { recursive: true });
  fs.mkdirSync(debug, { recursive: true });
  fs.writeFileSync(path.join(main, 'raw', `${RESOURCE}.pem`), pem);
  fs.writeFileSync(path.join(main, 'xml', 'network_security_config.xml'), securityXml(host));
  fs.writeFileSync(path.join(debug, 'network_security_config.xml'), securityXml(host, true));
}

function withNcCertificate(config) {
  config = withDangerousMod(config, [
    'android',
    (cfg) => {
      const host = checkHost(process.env.NC_SERVER_HOST);
      const pem = checkCertificate(process.env.NC_CA_CERT);
      writeFiles(cfg.modRequest.platformProjectRoot, pem, host);
      return cfg;
    },
  ]);
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application[0];
    app.$['android:networkSecurityConfig'] = '@xml/network_security_config';
    delete app.$['android:usesCleartextTraffic'];
    return cfg;
  });
}

module.exports = withNcCertificate;
module.exports.securityXml = securityXml;
module.exports.checkHost = checkHost;
module.exports.checkCertificate = checkCertificate;
module.exports.writeFiles = writeFiles;
