/**
 * @jest-environment node
 */
// Plugin de la APK que confía solo en la autoridad de NC para la dirección de Office 8-Bit.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require('../plugins/withNcCertificate');

const CERT = '-----BEGIN CERTIFICATE-----\nMIIBfake\n-----END CERTIFICATE-----\n';

describe('plugin del certificado de NC', () => {
  it('la versión que se instala solo confía en la autoridad de NC para esa dirección y sin HTTP', () => {
    const xml: string = plugin.securityXml('192.168.1.50');
    expect(xml).toContain('<domain includeSubdomains="false">192.168.1.50</domain>');
    expect(xml).toContain('<certificates src="@raw/nc_ca" />');
    expect(xml).not.toContain('src="user"');
    expect(xml).not.toContain('cleartextTrafficPermitted="true"');
    expect(xml).not.toContain('overridePins');
  });

  it('solo la versión de desarrollo deja hablar con Metro en la misma máquina', () => {
    const xml: string = plugin.securityXml('192.168.1.50', true);
    expect(xml).toMatch(/cleartextTrafficPermitted="true">\s*<domain includeSubdomains="false">localhost<\/domain>/);
    expect(xml).not.toMatch(/cleartextTrafficPermitted="true">[^]*192\.168\.1\.50/);
  });

  it('pide la dirección exacta, sin https ni puerto', () => {
    expect(plugin.checkHost('192.168.1.50')).toBe('192.168.1.50');
    expect(plugin.checkHost('Rocket.local')).toBe('rocket.local');
    for (const bad of [undefined, '', 'https://192.168.1.50', '192.168.1.50:8443', 'a b']) {
      expect(() => plugin.checkHost(bad)).toThrow(/NC_SERVER_HOST/);
    }
  });

  it('acepta solo el certificado público, nunca una clave privada', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nc-plugin-'));
    try {
      writeFileSync(join(dir, 'ca.pem'), CERT);
      writeFileSync(join(dir, 'clave.pem'), '-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n');
      expect(plugin.checkCertificate(join(dir, 'ca.pem'))).toBe(CERT);
      expect(() => plugin.checkCertificate(join(dir, 'clave.pem'))).toThrow(/clave privada/);
      expect(() => plugin.checkCertificate(join(dir, 'no-existe.pem'))).toThrow(/NC_CA_CERT/);
      expect(() => plugin.checkCertificate(undefined)).toThrow(/NC_CA_CERT/);

      plugin.writeFiles(join(dir, 'android'), CERT, '192.168.1.50');
      const res = join(dir, 'android', 'app', 'src');
      expect(readFileSync(join(res, 'main', 'res', 'raw', 'nc_ca.pem'), 'utf8')).toBe(CERT);
      expect(readFileSync(join(res, 'main', 'res', 'xml', 'network_security_config.xml'), 'utf8')).toBe(plugin.securityXml('192.168.1.50'));
      expect(readFileSync(join(res, 'debug', 'res', 'xml', 'network_security_config.xml'), 'utf8')).toContain('localhost');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
