import { networkInterfaces } from 'node:os';
import { existsSync } from 'node:fs';
import { concurrently } from 'concurrently';
import { createConnection } from 'node:net';
import { selectLanAddress } from './lan-addresses.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
if (process.env.NODE_ENV === 'production') throw new Error('Este comando es solo para pruebas locales.');
const { chosen, candidates } = selectLanAddress(networkInterfaces(), process.argv[2]);
if (!chosen) {
  console.error(`Indicá la IP local de la PC. Opciones: ${candidates.join(', ') || 'ninguna red física privada disponible'}.`);
  console.error('Ejemplo: npm run dev:lan -- 192.168.1.50');
  process.exit(1);
}
const inUse = port => new Promise(resolve => {
  const socket = createConnection({ host: '127.0.0.1', port });
  socket.setTimeout(1000);
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => { socket.destroy(); resolve(false); });
  socket.once('timeout', () => { socket.destroy(); resolve(false); });
});
if ((await Promise.all([inUse(Number(process.env.PORT || 3000)), inUse(4200)])).some(Boolean)) {
  console.error('La app ya está corriendo. Detenela con Ctrl+C en su terminal y después repetí este comando.');
  process.exit(1);
}
// Solo Angular se comparte con la red. La API sigue detrás del proxy local.
process.env.HOST = '127.0.0.1';
process.env.PUBLIC_URL = `http://${chosen}:4200`;
console.log(`\nMesa para probar en el teléfono: ${process.env.PUBLIC_URL}`);
console.log('Conectá el teléfono al mismo router/Wi-Fi. En la PC podés seguir usando http://localhost:4200.');
console.log('Recargá la central y abrí nuevamente el QR: los anteriores con localhost no sirven desde el teléfono.\n');
const { result } = concurrently([
  { name: 'api', command: 'npm run dev:api' },
  { name: 'web', command: 'ng serve --host 0.0.0.0 --port 4200 --proxy-config proxy.json' }
], { killOthersOn: ['failure','success'], prefix: 'name' });
try { await result; } catch { process.exitCode = 1; }
