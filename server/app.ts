import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { createHash, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import QRCode from 'qrcode';
import { z, ZodError } from 'zod';
import { all, one, id, iso, secret, passwordHash, transaction, createCafe, type DB, type Cafe, type User, type Table, type Product, type Option } from './db.ts';

export const VERSION = '0.1.0';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
function fail(status: number, message: string): never { throw new HttpError(status, message); }
const text = z.string().trim().min(1).max(120);
const key = z.string().uuid();
const stock = z.number().int().min(0).max(1_000_000).nullable();
const money = z.number().int().min(0).max(100_000_000);
const image = z.union([z.literal(''), z.url().refine(v => v.startsWith('https://'), 'La imagen debe usar HTTPS')]);
const productSchema = z.object({
  category_id: key, name: text, description: z.string().trim().max(500), price: money,
  available: z.boolean(), stock, image,
  options: z.array(z.object({ id: key.optional(), name: text, stock, enabled: z.boolean() })).max(30)
});
const orderSchema = z.object({
  idempotencyKey: key, visitId: key,
  lines: z.array(z.object({ productId: key, optionId: key.nullable(), quantity: z.number().int().min(1).max(50), note: z.string().trim().max(300) })).min(1).max(40)
});
type Line = { productId: string; productName: string; optionId: string|null; optionName: string|null; quantity: number; note: string; unitPrice: number; subtotal: number };
type Order = { id: string; cafe_id: string; table_id: string; visit_id: string; table_label: string; created_at: string; updated_at: string; status: string; total: number; currency: string; lines: string; idempotency_key: string; request_hash: string; receipt_token: string };
export function license(cafe: Cafe) {
  const days = Math.ceil((Date.parse(cafe.license_expires_at) - Date.now()) / 86400000);
  return { status: cafe.license_status === 'suspended' ? 'suspended' : days <= 0 ? 'expired' : cafe.license_status,
    expiresAt: cafe.license_expires_at, daysRemaining: Math.max(0, days), canOrder: cafe.license_status !== 'suspended' && days > 0 };
}
export function createApp(db: DB, config: { publicUrl?: string; secureCookie?: boolean; demo?: boolean; trustProxy?: boolean } = {}) {
  const app = express();
  if (config.trustProxy) app.set('trust proxy', 1);
  const streams = new Map<string, Set<Response>>();
  const publish = (cafeId: string) => {
    for (const res of streams.get(cafeId) || []) res.write(`event: refresh\ndata: ${JSON.stringify({ at: iso() })}\n\n`);
  };
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { "script-src": ["'self'"], "style-src": ["'self'", "'unsafe-inline'"], "img-src": ["'self'", 'https:', 'data:'], "connect-src": ["'self'"], "upgrade-insecure-requests": config.secureCookie ? [] : null } } }));
  app.use(express.json({ limit: '100kb' }));
  app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  app.use('/api', (req, _res, next) => {
    if (!['GET','HEAD','OPTIONS'].includes(req.method)) {
      if (!req.is('application/json')) return next(new HttpError(415, 'Usá application/json.'));
      const origin = req.headers.origin;
      const allowed = config.publicUrl ? new URL(config.publicUrl).origin : null;
      if (origin && origin !== allowed && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) return next(new HttpError(403, 'Origen no permitido.'));
    }
    next();
  });
  app.use('/api', rateLimit({ windowMs: 60000, limit: 240, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Demasiadas solicitudes. Esperá un minuto.' } }));
  app.use('/api/public', rateLimit({ windowMs: 60000, limit: 100, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Esperá un minuto antes de volver a intentar.' } }));
  app.get('/api/health', (_req, res) => res.json({ ok: true, version: VERSION, demo: !!config.demo, serverTime: iso() }));
  const session = (req: Request): User | undefined => {
    const token = req.headers.cookie?.split(';').map(p => p.trim()).find(p => p.startsWith('mesa_session='))?.slice(13);
    if (!token) return;
    return one<User>(db, 'SELECT u.id,u.cafe_id,u.email,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?', hash(token), iso());
  };
  const auth = (role?: User['role']) => (req: Request, res: Response, next: NextFunction) => {
    const user = session(req);
    if (!user) return next(new HttpError(401, 'Iniciá sesión para continuar.'));
    if (role && user.role !== role) return next(new HttpError(403, 'No tenés acceso a esta sección.'));
    res.locals.user = user; next();
  };
  const cafeFor = (res: Response) => one<Cafe>(db, 'SELECT * FROM cafes WHERE id=?', res.locals.user.cafe_id) || fail(404, 'Café no encontrado.');
  const tableFor = (token: string) => one<Table>(db, 'SELECT * FROM cafe_tables WHERE token=?', token) || fail(404, 'El enlace de esta mesa no es válido.');
  const editable = (res: Response) => { const cafe = cafeFor(res); if (!license(cafe).canOrder) fail(403, 'La licencia solo permite consultar y cerrar cuentas.'); return cafe; };
  const audit = (user: User, action: string, cafeId: string|null = user.cafe_id) => db.prepare('INSERT INTO audit VALUES (?,?,?,?,?)').run(id(), cafeId, user.id, action, iso());
  const shapeOrder = (o: Order) => ({ id: o.id, tableId: o.table_id, tableLabel: o.table_label, visitId: o.visit_id, createdAt: o.created_at, updatedAt: o.updated_at, status: o.status, total: o.total, currency: o.currency, lines: JSON.parse(o.lines) });
  const receipt = (o: Order) => ({ ...shapeOrder(o), receiptToken: o.receipt_token });
  const publicProduct = (p: Product) => ({ id: p.id, category_id: p.category_id, name: p.name, description: p.description, price: p.price, image: p.image,
    available: !!p.available && (p.stock === null || p.stock > 0), options: (JSON.parse(p.options) as Option[]).map(o => ({ id: o.id, name: o.name, enabled: o.enabled && (o.stock === null || o.stock > 0) })) });
  app.post('/api/auth/login', rateLimit({ windowMs: 15 * 60000, limit: 15, message: { error: 'Demasiados intentos. Esperá 15 minutos.' } }), (req, res) => {
    const input = z.object({ email: z.email().max(200), password: z.string().min(1).max(200) }).parse(req.body);
    const user = one<User & { password_hash: string }>(db, 'SELECT * FROM users WHERE email=?', input.email.toLowerCase());
    const [salt, expected] = (user?.password_hash || `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':');
    const computed = scryptSync(input.password, salt, 64);
    if (!user || !timingSafeEqual(computed, Buffer.from(expected, 'hex'))) fail(401, 'Correo o contraseña incorrectos.');
    const token = secret();
    db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(iso());
    db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hash(token), user.id, new Date(Date.now() + 12 * 3600000).toISOString());
    res.cookie('mesa_session', token, { httpOnly: true, sameSite: 'strict', secure: !!config.secureCookie, maxAge: 12 * 3600000, path: '/' });
    res.json({ id: user.id, cafe_id: user.cafe_id, name: user.name, email: user.email, role: user.role });
  });
  app.get('/api/auth/me', auth(), (_req, res) => res.json(res.locals.user));
  app.post('/api/auth/logout', (req, res) => {
    const token = req.headers.cookie?.split(';').map(p => p.trim()).find(p => p.startsWith('mesa_session='))?.slice(13);
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hash(token));
    res.clearCookie('mesa_session', { path: '/', httpOnly: true, sameSite: 'strict', secure: !!config.secureCookie }); res.json({ ok: true });
  });
  app.get('/api/demo', (_req, res) => {
    if (!config.demo) fail(404, 'No disponible.');
    res.json(all(db, 'SELECT t.label,t.token,c.name FROM cafe_tables t JOIN cafes c ON c.id=t.cafe_id ORDER BY c.name,t.label'));
  });
  app.get('/api/public/t/:token', (req, res) => {
    const table = tableFor(req.params.token);
    const cafe = one<Cafe>(db, 'SELECT * FROM cafes WHERE id=?', table.cafe_id)!;
    res.json({ cafe: { name: cafe.name, logo: cafe.logo, currency: cafe.currency, hours: cafe.hours }, table: { label: table.label, visitId: table.visit_id }, license: license(cafe),
      categories: all(db, 'SELECT id,name FROM categories WHERE cafe_id=? ORDER BY position,name', cafe.id),
      products: all<Product>(db, 'SELECT * FROM products WHERE cafe_id=? AND available=1 ORDER BY name', cafe.id).map(publicProduct) });
  });
  app.post('/api/public/t/:token/orders', (req, res) => {
    const input = orderSchema.parse(req.body), requestHash = hash(JSON.stringify({ visitId: input.visitId, lines: input.lines }));
    const result = transaction(db, () => {
      const table = tableFor(req.params.token);
      const existing = one<Order>(db, 'SELECT * FROM orders WHERE table_id=? AND idempotency_key=?', table.id, input.idempotencyKey);
      if (existing) { if (existing.request_hash !== requestHash) fail(409, 'Este identificador ya se usó para otro pedido.'); return existing; }
      const cafe = one<Cafe>(db, 'SELECT * FROM cafes WHERE id=?', table.cafe_id)!;
      if (!license(cafe).canOrder) fail(403, 'Este café no está recibiendo pedidos digitales. Podés pedir asistencia.');
      if (table.visit_id !== input.visitId) fail(409, 'La mesa se cerró. Actualizá la carta antes de pedir.');
      const lines: Line[] = input.lines.map(line => {
        const product = one<Product>(db, 'SELECT * FROM products WHERE id=? AND cafe_id=?', line.productId, cafe.id) || fail(400, 'Producto no disponible en este café.');
        const options: Option[] = JSON.parse(product.options);
        const option = options.find(o => o.id === line.optionId);
        if (!product.available || product.stock === 0 || (options.length && (!option || !option.enabled || option.stock === 0)) || (!options.length && line.optionId)) fail(409, `${product.name} ya no está disponible con esa selección.`);
        if ((product.stock !== null && product.stock < line.quantity) || (option?.stock !== null && option?.stock !== undefined && option.stock < line.quantity)) fail(409, `No hay suficiente stock de ${product.name}.`);
        const unitPrice = product.price;
        return { productId: product.id, productName: product.name, optionId: option?.id || null, optionName: option?.name || null, quantity: line.quantity, note: line.note, unitPrice, subtotal: unitPrice * line.quantity };
      });
      const total = lines.reduce((sum, line) => sum + line.subtotal, 0), now = iso(), orderId = id();
      db.prepare('INSERT INTO orders VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(orderId, cafe.id, table.id, table.visit_id, table.label, now, now, 'pending', total, cafe.currency, JSON.stringify(lines), input.idempotencyKey, requestHash, secret());
      return one<Order>(db, 'SELECT * FROM orders WHERE id=?', orderId)!;
    });
    publish(result.cafe_id); res.status(201).json(receipt(result));
  });
  app.get('/api/public/t/:token/receipts/:receipt', (req, res) => {
    const table = tableFor(req.params.token);
    const order = one<Order>(db, 'SELECT * FROM orders WHERE table_id=? AND receipt_token=?', table.id, req.params.receipt) || fail(404, 'Pedido no encontrado.');
    res.json(receipt(order));
  });
  app.post('/api/public/t/:token/alerts', (req, res) => {
    const input = z.object({ idempotencyKey: key, visitId: key, kind: z.enum(['waiter','bill']) }).parse(req.body);
    const table = tableFor(req.params.token), requestHash = hash(JSON.stringify({ kind: input.kind, visitId: input.visitId }));
    const existing = one<{ id: string; request_hash: string }>(db, 'SELECT * FROM alerts WHERE table_id=? AND idempotency_key=?', table.id, input.idempotencyKey);
    if (existing) { if (existing.request_hash !== requestHash) fail(409, 'Identificador ya utilizado.'); res.json({ id: existing.id }); return; }
    if (table.visit_id !== input.visitId) fail(409, 'La mesa se cerró. Actualizá la carta.');
    const pending = one<{ id: string }>(db, 'SELECT id FROM alerts WHERE table_id=? AND visit_id=? AND kind=? AND attended_at IS NULL', table.id, table.visit_id, input.kind);
    const alertId = pending?.id || id();
    if (!pending) db.prepare('INSERT INTO alerts VALUES (?,?,?,?,?,?,?,?,?,?)').run(alertId, table.cafe_id, table.id, table.visit_id, table.label, input.kind, iso(), null, input.idempotencyKey, requestHash);
    publish(table.cafe_id); res.status(201).json({ id: alertId });
  });

  app.use('/api/staff', auth('staff'));
  app.get('/api/staff/events', (req, res) => {
    const cafeId = res.locals.user.cafe_id as string;
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders(); res.write('retry: 3000\nevent: refresh\ndata: {}\n\n');
    if (!streams.has(cafeId)) streams.set(cafeId, new Set());
    streams.get(cafeId)!.add(res);
    const timer = setInterval(() => { if (!session(req)) { res.end(); return; } res.write(': heartbeat\n\n'); }, 20000);
    req.on('close', () => { clearInterval(timer); streams.get(cafeId)?.delete(res); if (!streams.get(cafeId)?.size) streams.delete(cafeId); });
  });
  app.get('/api/staff/dashboard', (_req, res) => {
    const cafe = cafeFor(res);
    const orders = all<Order>(db, 'SELECT * FROM orders WHERE cafe_id=? ORDER BY created_at DESC', cafe.id);
    const tables = all<Table>(db, 'SELECT * FROM cafe_tables WHERE cafe_id=? ORDER BY CAST(label AS INTEGER),label', cafe.id).map(t => {
      const current = orders.filter(o => o.table_id === t.id && o.visit_id === t.visit_id);
      const accepted = current.filter(o => !['pending','rejected'].includes(o.status));
      return { id: t.id, label: t.label, visitId: t.visit_id, token: t.token, total: accepted.reduce((sum, o) => sum + o.total, 0), pending: current.filter(o => o.status === 'pending').length,
        orderIds: accepted.map(o => o.id), occupied: current.some(o => o.status !== 'rejected'), url: `${config.publicUrl || 'http://localhost:4200'}/m/${t.token}` };
    });
    res.json({ cafe: { ...cafe, license: license(cafe) }, orders: orders.map(shapeOrder), tables,
      alerts: all(db, 'SELECT id,table_id,table_label,kind,created_at FROM alerts WHERE cafe_id=? AND attended_at IS NULL ORDER BY created_at', cafe.id),
      payments: all(db, 'SELECT id,table_label,total,currency,paid_at FROM payments WHERE cafe_id=? ORDER BY paid_at DESC LIMIT 100', cafe.id) });
  });
  app.patch('/api/staff/orders/:id', (req, res) => {
    const { status } = z.object({ status: z.enum(['accepted','rejected','preparing','ready','delivered']) }).parse(req.body);
    const cafe = cafeFor(res);
    transaction(db, () => {
      const order = one<Order>(db, 'SELECT * FROM orders WHERE id=? AND cafe_id=?', req.params.id, cafe.id) || fail(404, 'Pedido no encontrado.');
      if (order.status === status) return;
      const transitions: Record<string,string[]> = { pending: ['accepted','rejected'], accepted: ['preparing'], preparing: ['ready'], ready: ['delivered'], delivered: [], rejected: [] };
      if (!transitions[order.status].includes(status)) fail(409, 'El pedido ya cambió de estado. Actualizá la central.');
      if (status === 'accepted') {
        const lines: Line[] = JSON.parse(order.lines);
        const products = new Map<string, { product: Product; options: Option[]; quantity: number; optionQuantities: Map<string,number> }>();
        for (const line of lines) {
          if (!products.has(line.productId)) {
            const product = one<Product>(db, 'SELECT * FROM products WHERE id=? AND cafe_id=?', line.productId, cafe.id) || fail(409, 'Un producto fue eliminado. Rechazá el pedido.');
            products.set(product.id, { product, options: JSON.parse(product.options), quantity: 0, optionQuantities: new Map() });
          }
          const entry = products.get(line.productId)!;
          entry.quantity += line.quantity;
          if (line.optionId) entry.optionQuantities.set(line.optionId, (entry.optionQuantities.get(line.optionId) || 0) + line.quantity);
        }
        for (const { product, options, quantity, optionQuantities } of products.values()) {
          if (!product.available || (product.stock !== null && product.stock < quantity)) fail(409, `Stock insuficiente de ${product.name}. Rechazá el pedido o reponé stock.`);
          for (const [optionId, qty] of optionQuantities) {
            const option = options.find(o => o.id === optionId);
            if (!option || !option.enabled || (option.stock !== null && option.stock < qty)) fail(409, `Stock insuficiente para una opción de ${product.name}.`);
            if (option.stock !== null) option.stock -= qty;
          }
          db.prepare('UPDATE products SET stock=?,options=? WHERE id=? AND cafe_id=?').run(product.stock === null ? null : product.stock - quantity, JSON.stringify(options), product.id, cafe.id);
        }
      }
      db.prepare('UPDATE orders SET status=?,updated_at=? WHERE id=? AND cafe_id=?').run(status, iso(), order.id, cafe.id);
      audit(res.locals.user, `order.${status}:${order.id}`);
    });
    publish(cafe.id); res.json({ ok: true });
  });
  app.patch('/api/staff/alerts/:id', (req, res) => {
    const cafe = cafeFor(res);
    const changed = db.prepare('UPDATE alerts SET attended_at=? WHERE id=? AND cafe_id=?').run(iso(), req.params.id, cafe.id);
    if (!changed.changes) fail(404, 'Aviso no encontrado.');
    publish(cafe.id); res.json({ ok: true });
  });
  app.post('/api/staff/tables/:id/close', (req, res) => {
    const input = z.object({ visitId: key }).parse(req.body), cafe = cafeFor(res);
    const payment = transaction(db, () => {
      const t = one<Table>(db, 'SELECT * FROM cafe_tables WHERE id=? AND cafe_id=?', req.params.id, cafe.id) || fail(404, 'Mesa no encontrada.');
      const existing = one(db, 'SELECT * FROM payments WHERE visit_id=? AND cafe_id=? AND table_id=?', input.visitId, cafe.id, t.id);
      if (existing) return existing;
      if (t.visit_id !== input.visitId) fail(409, 'La mesa ya fue cerrada.');
      const pending = one<{ n: number }>(db, "SELECT count(*) n FROM orders WHERE table_id=? AND visit_id=? AND status='pending'", t.id, t.visit_id)!.n;
      if (pending) fail(409, 'Aceptá o rechazá los pedidos pendientes antes de cobrar.');
      const total = one<{ total: number }>(db, "SELECT COALESCE(SUM(total),0) total FROM orders WHERE table_id=? AND visit_id=? AND status NOT IN ('pending','rejected')", t.id, t.visit_id)!.total;
      const paymentId = id();
      db.prepare('INSERT INTO payments VALUES (?,?,?,?,?,?,?,?,?)').run(paymentId, cafe.id, t.id, t.visit_id, t.label, total, cafe.currency, iso(), res.locals.user.id);
      db.prepare("UPDATE orders SET status='delivered',updated_at=? WHERE table_id=? AND visit_id=? AND status NOT IN ('pending','rejected')").run(iso(), t.id, t.visit_id);
      db.prepare('UPDATE alerts SET attended_at=? WHERE table_id=? AND visit_id=? AND attended_at IS NULL').run(iso(), t.id, t.visit_id);
      db.prepare('UPDATE cafe_tables SET visit_id=? WHERE id=?').run(id(), t.id);
      audit(res.locals.user, `table.paid:${t.id}:${total}`);
      return one(db, 'SELECT * FROM payments WHERE id=?', paymentId);
    });
    publish(cafe.id); res.json(payment);
  });
  app.get('/api/staff/menu', (_req, res) => {
    const cafe = cafeFor(res);
    res.json({ categories: all(db, 'SELECT * FROM categories WHERE cafe_id=? ORDER BY position,name', cafe.id),
      products: all<Product>(db, 'SELECT * FROM products WHERE cafe_id=? ORDER BY name', cafe.id).map(p => ({ ...p, available: !!p.available, options: JSON.parse(p.options) })) });
  });
  app.post('/api/staff/categories', (req, res) => {
    const cafe = editable(res), input = z.object({ name: text }).parse(req.body), categoryId = id();
    db.prepare('INSERT INTO categories VALUES (?,?,?,?)').run(categoryId, cafe.id, input.name, 0); publish(cafe.id); res.status(201).json({ id: categoryId });
  });
  app.patch('/api/staff/categories/:id', (req, res) => {
    const cafe = editable(res), input = z.object({ name: text }).parse(req.body);
    if (!db.prepare('UPDATE categories SET name=? WHERE id=? AND cafe_id=?').run(input.name, req.params.id, cafe.id).changes) fail(404, 'Categoría no encontrada.');
    publish(cafe.id); res.json({ ok: true });
  });
  const saveProduct = (req: Request, res: Response, existingId?: string) => {
    const cafe = editable(res), input = productSchema.parse(req.body);
    if (!one(db, 'SELECT id FROM categories WHERE id=? AND cafe_id=?', input.category_id, cafe.id)) fail(400, 'Categoría de otro café.');
    const options = input.options.map(o => ({ ...o, id: o.id || id() }));
    if (new Set(options.map(o => o.id)).size !== options.length) fail(400, 'Opciones duplicadas.');
    const productId = existingId || id();
    const values = [input.category_id, input.name, input.description, input.price, input.available ? 1 : 0, input.stock, input.image, JSON.stringify(options)];
    if (existingId) { if (!db.prepare('UPDATE products SET category_id=?,name=?,description=?,price=?,available=?,stock=?,image=?,options=? WHERE id=? AND cafe_id=?').run(...values, existingId, cafe.id).changes) fail(404, 'Producto no encontrado.'); }
    else db.prepare('INSERT INTO products (category_id,name,description,price,available,stock,image,options,id,cafe_id) VALUES (?,?,?,?,?,?,?,?,?,?)').run(...values, productId, cafe.id);
    audit(res.locals.user, `menu.saved:${productId}`); publish(cafe.id); res.json({ id: productId });
  };
  app.post('/api/staff/products', (req, res) => saveProduct(req, res));
  app.put('/api/staff/products/:id', (req, res) => saveProduct(req, res, String(req.params.id)));
  app.post('/api/staff/tables', (req, res) => {
    const cafe = editable(res), input = z.object({ label: text }).parse(req.body);
    const tableId = id(); db.prepare('INSERT INTO cafe_tables VALUES (?,?,?,?,?)').run(tableId, cafe.id, input.label, secret(), id());
    publish(cafe.id); res.status(201).json({ id: tableId });
  });
  app.get('/api/staff/tables/:id/qr', async (req, res) => {
    const cafe = cafeFor(res);
    const table = one<Table>(db, 'SELECT * FROM cafe_tables WHERE id=? AND cafe_id=?', req.params.id, cafe.id) || fail(404, 'Mesa no encontrada.');
    const url = `${config.publicUrl || 'http://localhost:4200'}/m/${table.token}`;
    const svg = await QRCode.toString(url, { type: 'svg', margin: 3, errorCorrectionLevel: 'M', color: { dark: '#183e30', light: '#ffffff' } });
    res.type('image/svg+xml').send(svg);
  });
  app.patch('/api/staff/settings', (req, res) => {
    const cafe = editable(res);
    const input = z.object({ name: text, logo: image, currency: z.enum(['ARS','USD','UYU','CLP','EUR']), hours: z.string().trim().max(300) }).parse(req.body);
    if (input.currency !== cafe.currency && (one<{ n: number }>(db, "SELECT COUNT(*) n FROM orders o JOIN cafe_tables t ON t.id=o.table_id AND t.visit_id=o.visit_id WHERE o.cafe_id=? AND o.status NOT IN ('rejected')", cafe.id)!.n > 0)) fail(409, 'Cerrá todas las cuentas antes de cambiar la moneda.');
    db.prepare('UPDATE cafes SET name=?,logo=?,currency=?,hours=? WHERE id=?').run(input.name, input.logo, input.currency, input.hours, cafe.id);
    audit(res.locals.user, 'settings.updated'); publish(cafe.id); res.json({ ok: true });
  });
  app.get('/api/staff/users', (_req, res) => res.json(all(db, 'SELECT id,name,email FROM users WHERE cafe_id=?', res.locals.user.cafe_id)));
  app.post('/api/staff/users', (req, res) => {
    const cafe = editable(res), input = z.object({ name: text, email: z.email().max(200), password: z.string().min(12).max(200) }).parse(req.body);
    db.prepare('INSERT INTO users VALUES (?,?,?,?,?,?)').run(id(), cafe.id, input.email.toLowerCase(), input.name, passwordHash(input.password), 'staff');
    audit(res.locals.user, 'staff.created'); res.status(201).json({ ok: true });
  });
  app.post('/api/staff/support', (req, res) => {
    const cafe = cafeFor(res), { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    const until = enabled ? new Date(Date.now() + 3600000).toISOString() : null;
    db.prepare('UPDATE cafes SET support_until=? WHERE id=?').run(until, cafe.id);
    audit(res.locals.user, enabled ? 'support.authorized.1h' : 'support.revoked'); publish(cafe.id); res.json({ until });
  });
  app.post('/api/staff/heartbeat', (req, res) => {
    const cafe = cafeFor(res);
    const { version } = z.object({ version: z.string().regex(/^\d+\.\d+\.\d+$/).default(VERSION) }).parse(req.body);
    db.prepare('INSERT INTO heartbeats VALUES (?,?,?) ON CONFLICT(cafe_id) DO UPDATE SET last_seen=excluded.last_seen,version=excluded.version').run(cafe.id, iso(), version);
    res.json({ ok: true, version: VERSION });
  });
  app.post('/api/staff/errors', (req, res) => {
    const { code } = z.object({ code: z.enum(['NETWORK_INTERRUPTED','UNEXPECTED_UI_ERROR','REALTIME_DISCONNECTED']) }).parse(req.body);
    const cafe = cafeFor(res);
    db.prepare('INSERT INTO technical_errors VALUES (?,?,?,?)').run(id(), cafe.id, code, iso());
    db.prepare('DELETE FROM technical_errors WHERE created_at<?').run(new Date(Date.now() - 7 * 86400000).toISOString());
    res.json({ ok: true });
  });
  app.get('/api/staff/export', (_req, res) => {
    const cafe = cafeFor(res);
    res.attachment(`mesa-cafe-${cafe.id}-${iso().slice(0,10)}.json`).json({ exportedAt: iso(), cafe,
      categories: all(db, 'SELECT id,name,position FROM categories WHERE cafe_id=?', cafe.id),
      products: all<Product>(db, 'SELECT * FROM products WHERE cafe_id=?', cafe.id).map(p => ({ ...p, options: JSON.parse(p.options) })),
      tables: all(db, 'SELECT id,label FROM cafe_tables WHERE cafe_id=?', cafe.id),
      orders: all<Order>(db, 'SELECT * FROM orders WHERE cafe_id=? ORDER BY created_at', cafe.id).map(shapeOrder),
      payments: all(db, 'SELECT * FROM payments WHERE cafe_id=?', cafe.id), alerts: all(db, 'SELECT * FROM alerts WHERE cafe_id=?', cafe.id) });
  });
  app.use('/api/provider', auth('provider'));
  app.get('/api/provider/cafes', (_req, res) => res.json(all<Cafe>(db, 'SELECT * FROM cafes ORDER BY created_at DESC').map(c => ({ ...c, license: license(c) }))));
  app.post('/api/provider/cafes', (req, res) => {
    const input = z.object({ name: text, email: z.email().max(200), password: z.string().min(12).max(200) }).parse(req.body);
    const cafeId = transaction(db, () => { const result = createCafe(db, input.name, input.email, input.password); audit(res.locals.user, 'cafe.created.trial30', result); return result; });
    res.status(201).json({ id: cafeId });
  });
  app.patch('/api/provider/cafes/:id/license', (req, res) => {
    const input = z.object({ action: z.enum(['activate','extend','suspend']), days: z.number().int().min(1).max(730).optional() }).parse(req.body);
    transaction(db, () => {
      const cafe = one<Cafe>(db, 'SELECT * FROM cafes WHERE id=?', req.params.id) || fail(404, 'Café no encontrado.');
      if (input.action === 'suspend') db.prepare("UPDATE cafes SET license_status='suspended' WHERE id=?").run(cafe.id);
      else {
        const base = input.action === 'extend' ? Math.max(Date.now(), Date.parse(cafe.license_expires_at)) : Date.now();
        const status = input.action === 'activate' ? 'active' : cafe.license_status === 'trial' ? 'trial' : 'active';
        db.prepare('UPDATE cafes SET license_status=?,license_expires_at=? WHERE id=?').run(status, new Date(base + (input.days || 30) * 86400000).toISOString(), cafe.id);
      }
      audit(res.locals.user, `license.${input.action}:${input.days || 30}`, cafe.id);
    });
    publish(String(req.params.id)); res.json({ ok: true });
  });
  app.get('/api/provider/cafes/:id/diagnostics', (req, res) => {
    const cafe = one<Cafe>(db, 'SELECT * FROM cafes WHERE id=?', req.params.id) || fail(404, 'Café no encontrado.');
    if (!cafe.support_until || cafe.support_until <= iso()) fail(403, 'El café debe autorizar el soporte por una hora desde su central.');
    audit(res.locals.user, 'support.diagnostics.read', cafe.id);
    const central = one<{last_seen:string;version:string}>(db, 'SELECT last_seen,version FROM heartbeats WHERE cafe_id=?', cafe.id);
    res.json({ serverVersion: VERSION, serverTime: iso(), central: central ? {...central, online: Date.now()-Date.parse(central.last_seen) < 90000 } : null,
      errors: all(db, 'SELECT code,created_at FROM technical_errors WHERE cafe_id=? AND created_at>? ORDER BY created_at DESC LIMIT 40', cafe.id, new Date(Date.now() - 7 * 86400000).toISOString()) });
  });
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Ruta no encontrada.')));
  const web = resolve('dist/mesa-cafe/browser');
  if (existsSync(web)) { app.use(express.static(web, { index: false })); app.get('/{*path}', (_req, res) => res.sendFile(resolve(web, 'index.html'))); }
  app.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ZodError) { res.status(400).json({ error: error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') }); return; }
    if (error instanceof HttpError) { res.status(error.status).json({ error: error.message }); return; }
    if (error?.code?.startsWith('SQLITE_CONSTRAINT') || String(error?.message).includes('UNIQUE constraint')) { res.status(409).json({ error: 'Ya existe un registro con esos datos.' }); return; }
    if (error?.type === 'entity.parse.failed') { res.status(400).json({ error: 'JSON inválido.' }); return; }
    console.error('SERVER_ERROR', error instanceof Error ? error.message : 'unknown');
    res.status(500).json({ error: 'No pudimos completar la operación. Reintentá con el mismo pedido.' });
  });
  return app;
}
