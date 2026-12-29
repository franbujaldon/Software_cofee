import { DatabaseSync, backup } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

if (existsSync('.env')) process.loadEnvFile('.env');
const source = resolve(process.env.DATABASE_PATH || './data/mesa-cafe.sqlite');
const destination = resolve(process.argv[2] || `./data/backups/mesa-cafe-${new Date().toISOString().replace(/[:.]/g,'-')}.sqlite`);
if (!existsSync(source)) throw new Error('La base de origen no existe.');
if (existsSync(destination) || source === destination) throw new Error('El destino debe ser un archivo nuevo. No se sobrescriben respaldos.');
mkdirSync(dirname(destination), { recursive: true });
const db = new DatabaseSync(source, { readOnly: true });
try {
  await backup(db, destination);
  const copy = new DatabaseSync(destination, {readOnly:true});
  try { if (copy.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Error('El respaldo no pasó el chequeo de integridad.'); }
  finally {copy.close();}
  console.log(`Respaldo consistente creado y verificado: ${destination}`);
} finally { db.close(); }
