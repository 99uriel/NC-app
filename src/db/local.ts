// Tabla propia de la APK, fuera del espejo del servidor (no está en el esquema de NC).
// Guarda ajustes locales, por ahora solo la dirección de la PC.
export const LOCAL_SQL = `
CREATE TABLE IF NOT EXISTS local_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
`;

export const SERVER_URL_KEY = 'server_url';
