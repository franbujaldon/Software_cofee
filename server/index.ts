import { existsSync } from 'node:fs';
import { createApp } from './app.ts';
import { one, openDatabase, seed } from './db.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const demo = process.env.DEMO_MODE === 'true';
const production = process.env.NODE_ENV === 'production';
const publicUrl = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:4200';
const secureCookie = process.env.COOKIE_SECURE === 'true';
if (production && (demo || !secureCookie || !publicUrl.startsWith('https://'))) {
  throw new Error('Producción requiere DEMO_MODE=false, COOKIE_SECURE=true y PUBLIC_URL (o RENDER_EXTERNAL_URL) con HTTPS.');
}
const db = openDatabase(process.env.DATABASE_PATH || './data/mesa-cafe.sqlite');
if (production && one(db, "SELECT id FROM users WHERE email LIKE '%@mesa.demo' LIMIT 1")) throw new Error('No se permite reutilizar una base de demostración en producción. Configurá un disco nuevo.');
seed(db, demo);
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const server = createApp(db, { demo, publicUrl, secureCookie, trustProxy: process.env.TRUST_PROXY === '1' }).listen(port, host, () => {
  console.log(`Mesa API: http://${host}:${port} · modo ${demo ? 'demostración' : 'privado'} · versión 0.1.0`);
});
const shutdown = () => { server.close(() => { db.close(); process.exit(0); }); server.closeAllConnections(); };
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
