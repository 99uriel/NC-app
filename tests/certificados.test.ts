/**
 * @jest-environment node
 */
// Autoridad local de NC: con una conexión HTTPS real se comprueba lo mismo que hará el celular.
// Confía solo en la autoridad de NC y revisa que el certificado sea de la dirección exacta.
// Necesita bash y openssl (en Windows, Git Bash); si no están, se salta.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = join(__dirname, '..', 'scripts', 'certificados', 'nc-certificados.sh');

function hasTools(): boolean {
  try {
    execFileSync('bash', ['-c', 'command -v openssl'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
const maybe = hasTools() ? describe : describe.skip;

const run = (...args: string[]) => execFileSync('bash', [SCRIPT, ...args], { stdio: 'pipe' }).toString();

// Levanta un servidor HTTPS con el certificado de `dir` y se conecta confiando solo en `ca`.
async function connect(dir: string, ca: string): Promise<string> {
  const server = https.createServer(
    { cert: readFileSync(join(dir, 'servidor.pem')), key: readFileSync(join(dir, 'servidor-clave.pem')) },
    (_req, res) => res.end('ok'),
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    return await new Promise<string>((resolve) => {
      const req = https.get({ host: '127.0.0.1', port, path: '/', ca: readFileSync(ca), agent: false }, (res) => {
        res.resume();
        res.on('end', () => resolve('conecta'));
      });
      req.on('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
    });
  } finally {
    server.close();
  }
}

maybe('autoridad local de NC', () => {
  let root: string;
  let nc: string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'nc-cert-'));
    nc = join(root, 'nc');
    run('autoridad', nc);
    run('servidor', nc, '127.0.0.1');
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('con el certificado correcto conecta', async () => {
    expect(await connect(nc, join(nc, 'nc-ca.pem'))).toBe('conecta');
  });

  it('rechaza un certificado de otra autoridad', async () => {
    const other = join(root, 'ajena');
    run('autoridad', other);
    run('servidor', other, '127.0.0.1');
    expect(await connect(other, join(nc, 'nc-ca.pem'))).toBe('UNABLE_TO_VERIFY_LEAF_SIGNATURE');
  });

  it('rechaza un certificado de NC emitido para otra dirección', async () => {
    const elsewhere = join(root, 'otra-ip');
    run('autoridad', elsewhere);
    // Misma autoridad que la APK: se copia y se firma para otra IP.
    // Con Node y no con `cp`, que no existe en PowerShell.
    for (const file of ['nc-ca.pem', 'nc-ca-clave.pem']) copyFileSync(join(nc, file), join(elsewhere, file));
    run('servidor', elsewhere, '192.168.1.77');
    expect(await connect(elsewhere, join(nc, 'nc-ca.pem'))).toBe('ERR_TLS_CERT_ALTNAME_INVALID');
  });

  it('al renovar con la misma autoridad y dirección sigue conectando sin cambiar la APK', async () => {
    const before = readFileSync(join(nc, 'servidor.pem'), 'utf8');
    run('servidor', nc, '127.0.0.1');
    expect(readFileSync(join(nc, 'servidor.pem'), 'utf8')).not.toBe(before);
    expect(await connect(nc, join(nc, 'nc-ca.pem'))).toBe('conecta');
  });

  it('no reemplaza una autoridad existente ni guarda claves dentro del repo', () => {
    expect(() => run('autoridad', nc)).toThrow();
    expect(() => run('autoridad', join(__dirname, 'no-crear'))).toThrow();
  });
});
