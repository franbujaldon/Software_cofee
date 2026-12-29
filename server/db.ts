import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';

export const id = () => randomUUID();
export const secret = () => randomBytes(24).toString('base64url');
export const iso = () => new Date().toISOString();
export function passwordHash(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  if (version > 2) { db.close(); throw new Error('La base pertenece a una versión más nueva de Mesa.'); }
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS cafes (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, currency TEXT NOT NULL DEFAULT 'ARS', logo TEXT NOT NULL DEFAULT '',
      hours TEXT NOT NULL DEFAULT 'Lunes a sábados · 8:00 a 20:00',
      license_status TEXT NOT NULL CHECK(license_status IN ('trial','active','suspended')),
      trial_started_at TEXT NOT NULL, license_expires_at TEXT NOT NULL, support_until TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, cafe_id TEXT REFERENCES cafes(id), email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('staff','provider'))
    );
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS cafe_tables (
      id TEXT PRIMARY KEY, cafe_id TEXT NOT NULL REFERENCES cafes(id), label TEXT NOT NULL,
      token TEXT NOT NULL UNIQUE, visit_id TEXT NOT NULL, UNIQUE(cafe_id,label)
    );
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY, cafe_id TEXT NOT NULL REFERENCES cafes(id), name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY, cafe_id TEXT NOT NULL REFERENCES cafes(id), category_id TEXT NOT NULL REFERENCES categories(id),
      name TEXT NOT NULL, description TEXT NOT NULL, price INTEGER NOT NULL CHECK(price >= 0),
      available INTEGER NOT NULL DEFAULT 1, stock INTEGER CHECK(stock IS NULL OR stock >= 0),
      image TEXT NOT NULL DEFAULT '', options TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, cafe_id TEXT NOT NULL REFERENCES cafes(id), table_id TEXT NOT NULL REFERENCES cafe_tables(id),
      visit_id TEXT NOT NULL, table_label TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending','accepted','preparing','ready','delivered','rejected')),
      total INTEGER NOT NULL, currency TEXT NOT NULL, lines TEXT NOT NULL, idempotency_key TEXT NOT NULL, request_hash TEXT NOT NULL,
      receipt_token TEXT NOT NULL UNIQUE, UNIQUE(table_id,idempotency_key)
    );
    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY, cafe_id TEXT NOT NULL REFERENCES cafes(id), table_id TEXT NOT NULL REFERENCES cafe_tables(id),
      visit_id TEXT NOT NULL, table_label TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('waiter','bill')),
      created_at TEXT NOT NULL, attended_at TEXT, idempotency_key TEXT NOT NULL, request_hash TEXT NOT NULL,
      UNIQUE(table_id,idempotency_key)
    );
    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY, cafe_id TEXT NOT NULL REFERENCES cafes(id), table_id TEXT NOT NULL REFERENCES cafe_tables(id),
      visit_id TEXT NOT NULL UNIQUE, table_label TEXT NOT NULL, total INTEGER NOT NULL,
      currency TEXT NOT NULL, paid_at TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS technical_errors (
      id TEXT PRIMARY KEY, cafe_id TEXT NOT NULL REFERENCES cafes(id), code TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS heartbeats (
      cafe_id TEXT PRIMARY KEY REFERENCES cafes(id), last_seen TEXT NOT NULL, version TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit (
      id TEXT PRIMARY KEY, cafe_id TEXT REFERENCES cafes(id), user_id TEXT NOT NULL REFERENCES users(id),
      action TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS orders_cafe_visit ON orders(cafe_id,table_id,visit_id);
    CREATE INDEX IF NOT EXISTS alerts_cafe ON alerts(cafe_id,attended_at);
  `);
  if (version < 2) transaction(db, () => {
    const products = db.prepare(`SELECT p.id,p.name,p.options,EXISTS(
      SELECT 1 FROM users u WHERE u.cafe_id=p.cafe_id AND u.email IN ('cafe@mesa.demo','parque@mesa.demo')
    ) AS is_demo FROM products p`).all() as { id: string; name: string; options: string; is_demo: number }[];
    for (const product of products) {
      const options = JSON.parse(product.options).map((option: Option & { priceDelta?: number }) => {
        const { priceDelta, ...variety } = option;
        if (product.is_demo && product.name === 'Licuado') {
          if (variety.name === 'Frutilla' && priceDelta === 30000) variety.name = 'Frutilla y durazno';
          if (variety.name === 'Mixto' && priceDelta === 50000) variety.name = 'Mango';
        }
        return variety;
      });
      db.prepare('UPDATE products SET options=? WHERE id=?').run(JSON.stringify(options), product.id);
    }
    // Los importes y nombres de pedidos anteriores son snapshots y se conservan.
    db.exec('PRAGMA user_version=2');
  });
  return db;
}
export type DB = ReturnType<typeof openDatabase>;
export type Option = { id: string; name: string; stock: number | null; enabled: boolean };
export type Product = { id: string; cafe_id: string; category_id: string; name: string; description: string; price: number; available: number; stock: number | null; image: string; options: string };
export type Cafe = { id: string; name: string; currency: string; logo: string; hours: string; license_status: 'trial'|'active'|'suspended'; license_expires_at: string; trial_started_at: string; support_until: string|null; created_at: string };
export type Table = { id: string; cafe_id: string; label: string; token: string; visit_id: string };
export type User = { id: string; cafe_id: string|null; email: string; name: string; role: 'staff'|'provider' };
export function one<T>(db: DB, sql: string, ...args: any[]): T | undefined { return db.prepare(sql).get(...args) as T | undefined; }
export function all<T>(db: DB, sql: string, ...args: any[]): T[] { return db.prepare(sql).all(...args) as T[]; }
export function transaction<T>(db: DB, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const result = work(); db.exec('COMMIT'); return result; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
export function createCafe(db: DB, name: string, email: string, password: string) {
  const cafeId = id(), now = iso();
  db.prepare('INSERT INTO cafes (id,name,license_status,trial_started_at,license_expires_at,created_at) VALUES (?,?,?,?,?,?)')
    .run(cafeId, name, 'trial', now, new Date(Date.now() + 30 * 86400000).toISOString(), now);
  db.prepare('INSERT INTO users VALUES (?,?,?,?,?,?)').run(id(), cafeId, email.toLowerCase(), 'Encargado/a', passwordHash(password), 'staff');
  for (const label of ['4','7']) db.prepare('INSERT INTO cafe_tables VALUES (?,?,?,?,?)').run(id(), cafeId, label, secret(), id());
  return cafeId;
}
export function seed(db: DB, demo: boolean) {
  if (one(db, 'SELECT id FROM users LIMIT 1')) return;
  const providerEmail = demo ? undefined : process.env.PROVIDER_EMAIL;
  const providerPassword = demo ? undefined : process.env.PROVIDER_PASSWORD;
  if (!demo && (!providerEmail || !providerPassword || providerPassword.length < 12)) {
    throw new Error('Configurá PROVIDER_EMAIL y PROVIDER_PASSWORD (12 caracteres) o DEMO_MODE=true para la demo local.');
  }
  transaction(db, () => {
    db.prepare('INSERT INTO users VALUES (?,?,?,?,?,?)').run(id(), null, providerEmail || 'proveedor@mesa.demo', process.env.PROVIDER_NAME || 'Fran', passwordHash(providerPassword || 'ProveedorDemo2026!'), 'provider');
    if (!demo) return;
    const cafeIds = [createCafe(db, 'Café Jacarandá', 'cafe@mesa.demo', 'CafeDemo2026!'), createCafe(db, 'Café del Parque', 'parque@mesa.demo', 'ParqueDemo2026!')];
    for (const cafeId of cafeIds) {
      const hot = id(), cold = id();
      db.prepare('INSERT INTO categories VALUES (?,?,?,?)').run(hot, cafeId, 'Café y chocolate', 0);
      db.prepare('INSERT INTO categories VALUES (?,?,?,?)').run(cold, cafeId, 'Licuados y frescos', 1);
      db.prepare('INSERT INTO products VALUES (?,?,?,?,?,?,?,?,?,?)').run(id(), cafeId, hot, 'Submarino', 'Leche caliente, una barra de chocolate y un pequeño ritual.', 380000, 1, 20, '', '[]');
      const options: Option[] = [
        { id: id(), name: 'Banana', stock: 15, enabled: true },
        { id: id(), name: 'Frutilla y durazno', stock: 12, enabled: true },
        { id: id(), name: 'Mango', stock: 8, enabled: true }
      ];
      db.prepare('INSERT INTO products VALUES (?,?,?,?,?,?,?,?,?,?)').run(id(), cafeId, cold, 'Licuado', 'Fruta de verdad, leche fresca y tu sabor favorito.', 420000, 1, null, '', JSON.stringify(options));
    }
  });
}
