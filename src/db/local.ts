// Tablas de la APK. Las de la PC no se copian aquí: la app solo usa estas.
//
// El servidor no ofrece una descarga completa de sus tablas, así que la copia local guarda las
// respuestas de la API tal como llegan (copia de consulta) y una cola de envíos (outbox) con
// lo que se capturó sin conexión. La PC sigue siendo la fuente de verdad.
export const LOCAL_SQL = `
CREATE TABLE IF NOT EXISTS local_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- Pedidos vistos por última vez en la PC: resumen para listas y detalle completo en JSON.
CREATE TABLE IF NOT EXISTS cache_orders (
    id INTEGER PRIMARY KEY,
    folio TEXT NOT NULL,
    state TEXT NOT NULL,
    due_local TEXT NOT NULL,
    due_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    name TEXT NOT NULL,
    name_normalized TEXT NOT NULL,
    phone TEXT,
    client_id INTEGER,
    summary TEXT,
    locations TEXT,
    detail TEXT,
    detail_at TEXT,
    listed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cache_orders_due ON cache_orders(due_local);

-- Clientas conocidas, para buscar y detectar duplicados sin conexión.
CREATE TABLE IF NOT EXISTS cache_clients (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    name_normalized TEXT NOT NULL,
    phone TEXT,
    measurements TEXT,
    updated_at TEXT NOT NULL
);

-- Ubicaciones, servicios del catálogo y responsables (respuesta de config).
CREATE TABLE IF NOT EXISTS cache_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    fetched_at TEXT NOT NULL
);

-- Cola de envíos: lo capturado en el celular que la PC todavía no confirma.
CREATE TABLE IF NOT EXISTS outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('create_order')),
    request_key TEXT NOT NULL UNIQUE,
    payload TEXT NOT NULL,
    label TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'conflict', 'rejected')),
    error TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    order_id INTEGER,
    folio TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outbox_status ON outbox(status, id);
`;

export const SERVER_URL_KEY = 'server_url';
// PC dueña del archivo principal (ver servers.ts).
export const MAIN_SERVER_KEY = 'main_server';
export const LAST_USER_KEY = 'last_user';
export const CACHE_USER_KEY = 'cache_user_id';
export const LAST_SYNC_KEY = 'last_sync_at';
export const SYNC_SINCE_KEY = 'sync_since';
export const FULL_SYNC_KEY = 'full_sync_at';
