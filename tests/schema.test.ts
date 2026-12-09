/**
 * @jest-environment node
 */
// Comprueba el esquema de NC con una base SQLite en memoria y datos ficticios.
// Usa node:sqlite (incluido en Node), sin dependencias nuevas.
import fs from 'node:fs';
import path from 'node:path';

import { SCHEMA_SQL } from '../src/db/schema';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite');

const TABLES = [
  'users', 'sessions', 'clients', 'client_measurements', 'locations', 'catalog',
  'orders', 'order_measurements', 'order_items', 'garments', 'service_units',
  'movements', 'payments', 'deliveries', 'tickets', 'notices', 'cash_closures',
  'expenses', 'audit',
];

function freshDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);
  return db;
}

const NOW = '2026-12-09T12:00:00-06:00';

function seed(db: InstanceType<typeof DatabaseSync>) {
  db.exec(`INSERT INTO users (id, username, name, password, role, created_at, updated_at)
           VALUES (1, 'demo', 'Usuario Demo', '', 'admin', '${NOW}', '${NOW}')`);
  db.exec(`INSERT INTO clients (id, name, name_normalized, phone, created_by, created_at, updated_at)
           VALUES (1, 'Clienta Ficticia', 'clienta ficticia', '0000000000', 1, '${NOW}', '${NOW}')`);
}

function insertOrder(db: InstanceType<typeof DatabaseSync>, total: number, key: string) {
  db.prepare(
    `INSERT INTO orders (client_id, created_by, created_at, updated_at, due_at, due_local,
                         total_minor, state, request_key, request_hash)
     VALUES (1, 1, ?, ?, ?, ?, ?, 'pending', ?, 'hash')`,
  ).run(NOW, NOW, NOW, '2026-12-12', total, key);
}

describe('esquema de NC', () => {
  it('es idéntico al de docs/especificacion-completa-nc.md', () => {
    const doc = fs.readFileSync(path.join(__dirname, '../docs/especificacion-completa-nc.md'), 'utf8');
    const block = /## 5\. Esquema SQLite[\s\S]*?```sql\n([\s\S]*?)```/.exec(doc);
    expect(block).not.toBeNull();
    expect(SCHEMA_SQL).toContain((block as RegExpExecArray)[1]);
  });

  it('crea las 19 tablas y es repetible', () => {
    const db = freshDb();
    db.exec(SCHEMA_SQL); // segunda vez: IF NOT EXISTS no debe fallar
    const names = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r: { name: string }) => r.name)
      .sort();
    expect(names).toEqual([...TABLES].sort());
  });

  it('rechaza un pedido con total 0 o negativo (importes en centavos > 0)', () => {
    const db = freshDb();
    seed(db);
    expect(() => insertOrder(db, 0, 'clave-de-prueba-0000')).toThrow();
    expect(() => insertOrder(db, -100, 'clave-de-prueba-0001')).toThrow();
    expect(() => insertOrder(db, 25000, 'clave-de-prueba-0002')).not.toThrow();
  });

  it('no duplica pedidos con la misma request_key (idempotencia)', () => {
    const db = freshDb();
    seed(db);
    insertOrder(db, 25000, 'clave-de-prueba-0003');
    expect(() => insertOrder(db, 25000, 'clave-de-prueba-0003')).toThrow();
  });

  it('respeta las claves foráneas y los estados válidos', () => {
    const db = freshDb();
    seed(db);
    expect(() =>
      db
        .prepare(
          `INSERT INTO orders (client_id, created_by, created_at, updated_at, due_at, due_local,
                               total_minor, state, request_key, request_hash)
           VALUES (999, 1, ?, ?, ?, ?, 100, 'pending', 'clave-de-prueba-0004', 'h')`,
        )
        .run(NOW, NOW, NOW, '2026-12-12'),
    ).toThrow();
    expect(() =>
      db
        .prepare(
          `INSERT INTO orders (client_id, created_by, created_at, updated_at, due_at, due_local,
                               total_minor, state, request_key, request_hash)
           VALUES (1, 1, ?, ?, ?, ?, 100, 'inventado', 'clave-de-prueba-0005', 'h')`,
        )
        .run(NOW, NOW, NOW, '2026-12-12'),
    ).toThrow();
  });
});
