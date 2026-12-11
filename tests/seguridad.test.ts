// Puertas de entrada del celular: enlaces externos, respaldo y permisos.
import appJson from '../app.json';
import { redirectSystemPath } from '../app/+native-intent';

describe('puertas de entrada del celular', () => {
  it('un enlace de fuera siempre abre Inicio, aunque apunte a una pantalla o venga mal formado', () => {
    for (const path of ['ncapp://ticket/12', 'ncapp://cobro/5?monto=100', 'ncapp://pedido/%E0%A4%A', '']) {
      expect(redirectSystemPath({ path, initial: true })).toBe('/');
      expect(redirectSystemPath({ path, initial: false })).toBe('/');
    }
  });

  it('los datos de clientas no van al respaldo de Google y no pide permisos que no usa', () => {
    expect(appJson.expo.android.allowBackup).toBe(false);
    expect(appJson.expo.android.blockedPermissions).toEqual(
      expect.arrayContaining(['android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.WRITE_EXTERNAL_STORAGE']),
    );
  });
});
