// Cada PC tiene su propio archivo en el celular: copia, cola de envíos, cobros y gastos por confirmar
// y último usuario. Así, un pedido capturado para una PC nunca se sube a otra, aunque las dos tengan
// el mismo número de usuario (el administrador siempre es el 1).
//
// El archivo principal es de la primera PC que se usó (en un celular ya instalado, la que tenía
// guardada) y además recuerda cuál es la dirección actual.
import { MAIN_SERVER_KEY } from './local';
import { readMeta, readServerUrl, saveServerUrl, writeMeta } from './meta';
import type { Db } from './types';

// https://pc y https://pc:443 son la misma PC.
const serverKey = (url: string) => url.toLowerCase().replace(/^https:\/\//, '').replace(/:443$/, '');

export const sameServer = (a: string, b: string) => serverKey(a) === serverKey(b);

// El nombre conserva la dirección completa, así dos direcciones nunca comparten archivo.
export const serverDbName = (url: string) =>
  `nc-operativo-${serverKey(url).replace(/[^a-z0-9.-]/g, (c) => `_${c.charCodeAt(0).toString(16)}`)}.db`;

export interface ServerStore {
  main: Db;
  // Última dirección usada, si hay.
  saved: string | null;
  // Archivo de esa PC. Solo se abre una vez: cada archivo lleva su fila de escrituras.
  dbFor: (url: string) => Promise<Db>;
  choose: (url: string) => Promise<void>;
}

export async function openServers(open: (name?: string) => Promise<Db>): Promise<ServerStore> {
  const main = await open();
  const saved = await readServerUrl(main);
  let owner = await readMeta(main, MAIN_SERVER_KEY);
  // Celular con una versión anterior: lo que ya tiene es de la PC que estaba guardada.
  if (owner === null && saved !== null) {
    await writeMeta(main, MAIN_SERVER_KEY, saved);
    owner = saved;
  }
  const others = new Map<string, Promise<Db>>();
  return {
    main,
    saved,
    async dbFor(url) {
      if (owner === null) {
        await writeMeta(main, MAIN_SERVER_KEY, url);
        owner = url;
      }
      if (sameServer(owner, url)) return main;
      const name = serverDbName(url);
      let opened = others.get(name);
      if (!opened) {
        opened = open(name);
        others.set(name, opened);
        opened.catch(() => others.delete(name));
      }
      return opened;
    },
    choose: (url) => saveServerUrl(main, url),
  };
}
