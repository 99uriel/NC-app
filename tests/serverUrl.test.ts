import { normalizeServerUrl, ServerUrlError } from '../src/config/serverUrl';

describe('normalizeServerUrl', () => {
  it('acepta una IP privada con puerto', () => {
    expect(normalizeServerUrl('https://192.168.1.50:8443')).toBe('https://192.168.1.50:8443');
  });

  it('agrega https:// y quita espacios y la diagonal final', () => {
    expect(normalizeServerUrl('  192.168.1.50:8443/  ')).toBe('https://192.168.1.50:8443');
  });

  it('acepta un nombre de equipo', () => {
    expect(normalizeServerUrl('https://oficina.local:8443')).toBe('https://oficina.local:8443');
  });

  it('rechaza http://', () => {
    expect(() => normalizeServerUrl('http://192.168.1.50:8443')).toThrow(ServerUrlError);
  });

  it('rechaza vacío, rutas, consultas y puertos fuera de rango', () => {
    for (const bad of ['', '   ', 'https://192.168.1.50:8443/operativo', 'https://pc?x=1', 'https://pc:0', 'https://pc:70000', 'https://']) {
      expect(() => normalizeServerUrl(bad)).toThrow(ServerUrlError);
    }
  });
});
