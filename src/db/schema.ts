// Esquema de NC Operativo: copia exacta de docs/especificacion-completa-nc.md, sección 5.
// No se cambia. La prueba tests/schema.test.ts comprueba que sigue igual al documento.
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin','nancy','planchado','sin_acceso')),
    overrides TEXT NOT NULL DEFAULT '{}',
    notices INTEGER NOT NULL DEFAULT 1 CHECK (notices IN (0,1)),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf TEXT NOT NULL,
    expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS clients (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    name_normalized TEXT NOT NULL,
    phone TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL DEFAULT 'NC OPERATIVO',
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS clients_phone ON clients(phone);
CREATE TABLE IF NOT EXISTS client_measurements (
    client_id INTEGER PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
    measurements TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS locations (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE COLLATE NOCASE,
    label TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('pending','ready','other')),
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS catalog (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL REFERENCES clients(id),
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    due_at TEXT NOT NULL,
    due_local TEXT NOT NULL,
    total_minor INTEGER NOT NULL CHECK (total_minor > 0),
    state TEXT NOT NULL CHECK (state IN ('pending','work','ironing','review','ready','delivered','cancelled')),
    version INTEGER NOT NULL DEFAULT 1,
    notes TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'NC OPERATIVO',
    request_key TEXT NOT NULL UNIQUE,
    request_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_due ON orders(state, due_at);
CREATE TABLE IF NOT EXISTS order_measurements (
    order_id INTEGER PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
    measurements TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    catalog_id INTEGER REFERENCES catalog(id),
    description TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_minor INTEGER NOT NULL CHECK (unit_minor >= 0),
    notes TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS garments (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    label TEXT NOT NULL,
    location_id INTEGER REFERENCES locations(id),
    delivered_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS service_units (
    id INTEGER PRIMARY KEY,
    item_id INTEGER NOT NULL REFERENCES order_items(id),
    garment_id INTEGER REFERENCES garments(id),
    assigned_to INTEGER REFERENCES users(id),
    started_at TEXT,
    completed_at TEXT,
    completed_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS units_assignment ON service_units(assigned_to);
CREATE TABLE IF NOT EXISTS movements (
    id INTEGER PRIMARY KEY,
    garment_id INTEGER NOT NULL REFERENCES garments(id),
    from_id INTEGER REFERENCES locations(id),
    to_id INTEGER REFERENCES locations(id),
    event TEXT NOT NULL CHECK (event IN ('receive','move','deliver')),
    occurred_at TEXT NOT NULL,
    actor_id INTEGER NOT NULL REFERENCES users(id),
    reason TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    method TEXT NOT NULL CHECK (method IN ('cash','transfer')),
    kind TEXT NOT NULL CHECK (kind IN ('complete','advance','partial','settlement')),
    received_at TEXT NOT NULL,
    received_by INTEGER NOT NULL REFERENCES users(id),
    reference TEXT NOT NULL DEFAULT '',
    reversed_at TEXT,
    reversed_by INTEGER REFERENCES users(id),
    reverse_reason TEXT,
    request_key TEXT NOT NULL UNIQUE,
    request_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payments_received ON payments(received_at);
CREATE TABLE IF NOT EXISTS deliveries (
    order_id INTEGER PRIMARY KEY REFERENCES orders(id),
    delivered_at TEXT NOT NULL,
    actor_id INTEGER NOT NULL REFERENCES users(id),
    override_reason TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tickets (
    id TEXT PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    version INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('order','payment')),
    issued_at TEXT NOT NULL,
    issued_by INTEGER NOT NULL REFERENCES users(id),
    snapshot TEXT NOT NULL,
    UNIQUE (order_id, version)
);
CREATE TABLE IF NOT EXISTS notices (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    order_id INTEGER NOT NULL REFERENCES orders(id),
    kind TEXT NOT NULL CHECK (kind IN ('late','today','tomorrow')),
    due_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    read_at TEXT,
    resolved_at TEXT,
    UNIQUE(user_id, order_id, kind, due_at)
);
CREATE TABLE IF NOT EXISTS cash_closures (
    business_day TEXT PRIMARY KEY,
    actor_id INTEGER NOT NULL REFERENCES users(id),
    expected_minor INTEGER NOT NULL,
    counted_minor INTEGER NOT NULL,
    transfer_minor INTEGER NOT NULL,
    notes TEXT NOT NULL,
    closed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY,
    category TEXT NOT NULL,
    expense_date TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    request_key TEXT NOT NULL UNIQUE,
    request_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS expenses_date ON expenses(expense_date);
CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY,
    actor_id INTEGER NOT NULL REFERENCES users(id),
    occurred_at TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    detail TEXT NOT NULL
);
`;
