// Dirección del servidor local de la PC. Solo HTTPS, solo origen (sin rutas).
// Ejemplo válido: https://192.168.1.50:8443

export class ServerUrlError extends Error {}

const ORIGIN = /^https:\/\/([a-z0-9]([a-z0-9.-]*[a-z0-9])?|\[[0-9a-f:]+\])(:(\d{1,5}))?$/i;

export function normalizeServerUrl(input: string): string {
  let text = input.trim();
  if (!text) throw new ServerUrlError('Escribe la dirección de la PC.');
  if (/^http:\/\//i.test(text)) {
    throw new ServerUrlError('La dirección debe empezar con https://, no con http://.');
  }
  if (!/^https:\/\//i.test(text)) text = `https://${text}`;
  text = text.replace(/\/+$/, '');
  const match = ORIGIN.exec(text);
  if (!match) {
    throw new ServerUrlError('La dirección no es válida. Ejemplo: https://192.168.1.50:8443');
  }
  const port = match[4];
  if (port !== undefined && (Number(port) < 1 || Number(port) > 65535)) {
    throw new ServerUrlError('El puerto debe estar entre 1 y 65535.');
  }
  // Origen en minúsculas, igual que lo compara el navegador.
  return text.toLowerCase();
}
