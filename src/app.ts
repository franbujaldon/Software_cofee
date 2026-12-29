import { Component, OnDestroy, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IconComponent } from './icon';
import { DialogDirective } from './dialog';
import { newId } from './new-id';
import { changeCartLine, refreshCartPrices, type CartLine } from './cart';

type Nav = 'orders'|'tables'|'menu'|'history'|'settings';
@Component({ selector: 'app-root', imports: [CommonModule, FormsModule, IconComponent, DialogDirective], templateUrl: './app.html' })
export class AppComponent implements OnInit, OnDestroy {
  user = signal<any>(null); dashboard = signal<any>(null); menu = signal<any>(null); publicMenu = signal<any>(null);
  cafes = signal<any[]>([]); demoLinks = signal<any[]>([]); health = signal<any>(null);
  busy = signal(false); booting = signal(true); connected = signal(false); message = signal(''); error = signal('');
  cart = signal<CartLine[]>([]); receipts = signal<any[]>([]); modal = signal<any>(null); cartOpen = signal(false);
  diagnostics = signal<any>(null); staff = signal<any[]>([]);
  nav: Nav = 'orders'; filter = 'all'; category = 'all'; search = '';
  email = ''; password = ''; loginKind = 'staff';
  qty = 1; selectedOption = ''; note = ''; productDraft: any = null;
  categoryName = ''; newTable = ''; newCategoryNames: Record<string,string> = {};
  settingsDraft: any = null; staffDraft = { name: '', email: '', password: '' };
  newCafe = { name: '', email: '', password: '' }; licenseDays: Record<string,number> = {};
  selectedTable = signal<any>(null); token = location.pathname.match(/^\/m\/([\w-]+)\/?$/)?.[1] || '';
  readonly today = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  readonly statusNames: Record<string,string> = { pending: 'Por aceptar', accepted: 'Aceptado', preparing: 'En preparación', ready: 'Listo', delivered: 'Entregado', rejected: 'Rechazado' };
  readonly licenseNames: Record<string,string> = { trial: 'Prueba gratuita', active: 'Licencia activa', expired: 'Licencia vencida', suspended: 'Suspendida' };
  readonly optionEnabled = (option: any) => option.enabled;
  tableMatches(id: string) { return (table: any) => table.id === id; }
  private events?: EventSource; private poll?: ReturnType<typeof setInterval>; private toastTimer?: ReturnType<typeof setTimeout>;
  private refreshing = false; private alertKey: { kind: string; key: string; visitId: string }|null = null;
  pendingSend: any = null;
  get currency() { return this.publicMenu()?.cafe.currency || this.dashboard()?.cafe.currency || 'ARS'; }
  get total() { return this.cart().reduce((sum, l) => sum + l.unitPrice * l.quantity, 0); }
  get cartCount() { return this.cart().reduce((sum, l) => sum + l.quantity, 0); }
  get activeOrders(): any[] {
    const d = this.dashboard(); if (!d) return [];
    const visits = new Set(d.tables.map((t: any) => t.visitId));
    return d.orders.filter((o: any) => visits.has(o.visitId) && o.status !== 'rejected' && o.status !== 'delivered');
  }
  get filteredOrders(): any[] { return this.activeOrders.filter(o => this.filter === 'all' || (this.filter === 'pending' ? o.status === 'pending' : this.filter === 'preparing' ? ['accepted','preparing'].includes(o.status) : o.status === this.filter)); }
  count(status: string) { return status === 'all' ? this.activeOrders.length : this.activeOrders.filter(o => status === 'preparing' ? ['accepted','preparing'].includes(o.status) : o.status === status).length; }
  get occupied() { return this.dashboard()?.tables.filter((t: any) => t.occupied).length || 0; }
  get openTotal() { return this.dashboard()?.tables.reduce((s: number, t: any) => s + t.total, 0) || 0; }
  get paidToday() { return this.dashboard()?.payments.filter((p: any) => new Date(p.paid_at).toDateString() === new Date().toDateString()).reduce((s: number,p: any) => s+p.total,0) || 0; }
  get publicProducts(): any[] { return (this.publicMenu()?.products || []).filter((p: any) => (this.category === 'all' || p.category_id === this.category) && `${p.name} ${p.description}`.toLowerCase().includes(this.search.toLowerCase())); }
  get displayMenuProducts(): any[] { return (this.menu()?.products || []).filter((p: any) => p.name.toLowerCase().includes(this.search.toLowerCase())); }
  async api(path: string, method = 'GET', body?: any): Promise<any> {
    let response: Response;
    try { response = await fetch(`/api${path}`, { method, credentials: 'same-origin', signal: AbortSignal.timeout(15000), headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); }
    catch { throw new Error('No hay conexión con el servidor. Conservamos el pedido: reintentá cuando vuelva.'); }
    const data = await response.json().catch(() => ({ error: 'El servidor no devolvió una respuesta válida.' }));
    if (!response.ok) { if (response.status === 401 && this.user()) { this.user.set(null); this.events?.close(); clearInterval(this.poll); this.dashboard.set(null); this.modal.set(null); } throw Object.assign(new Error(data.error || 'No pudimos completar la operación.'), { status: response.status }); }
    return data;
  }
  async ngOnInit() {
    try {
      this.health.set(await this.api('/health'));
      if (this.token) {
        const saved = this.readStorage(`mesa:${this.token}`);
        if (saved) { this.cart.set(saved.cart || []); this.pendingSend = saved.pending || null; this.receipts.set(saved.receipts || []); }
        await this.refreshPublic(); this.poll = setInterval(() => void this.refreshPublic().catch(() => this.connected.set(false)), 8000);
      } else {
        if (this.health().demo) this.demoLinks.set(await this.api('/demo'));
        try { this.user.set(await this.api('/auth/me')); } catch { /* Sin sesión es la pantalla de acceso. */ }
        if (this.user()) await this.loadSession();
      }
    } catch (e) { this.showError(e); }
    finally { this.booting.set(false); }
  }
  ngOnDestroy() { this.events?.close(); clearInterval(this.poll); clearTimeout(this.toastTimer); }
  async run(fn: () => Promise<void>) { if (this.busy()) return; this.busy.set(true); this.error.set(''); try { await fn(); } catch (e) { this.showError(e); } finally { this.busy.set(false); } }
  showError(e: any) { this.error.set(e?.message || 'Ocurrió un error. Intentá nuevamente.'); }
  notify(value: string) { this.message.set(value); clearTimeout(this.toastTimer); this.toastTimer = setTimeout(() => this.message.set(''), 5500); }
  money(cents: number, currency = this.currency) { return new Intl.NumberFormat('es-AR', { style: 'currency', currency, maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(cents / 100); }
  time(value: string) { return new Date(value).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }); }
  date(value: string) { return new Date(value).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' }); }
  ago(value: string) { const mins = Math.floor((Date.now() - Date.parse(value)) / 60000); return mins < 1 ? 'Ahora' : `Hace ${mins} min`; }
  fillDemo(kind: string) {
    this.loginKind = kind;
    this.email = kind === 'provider' ? 'proveedor@mesa.demo' : kind === 'park' ? 'parque@mesa.demo' : 'cafe@mesa.demo';
    this.password = kind === 'provider' ? 'ProveedorDemo2026!' : kind === 'park' ? 'ParqueDemo2026!' : 'CafeDemo2026!';
  }
  login() { void this.run(async () => { this.user.set(await this.api('/auth/login', 'POST', { email: this.email, password: this.password })); this.password = ''; await this.loadSession(); }); }
  async loadSession() {
    clearInterval(this.poll); this.events?.close();
    if (this.user().role === 'provider') { await this.refreshProvider(); this.poll = setInterval(() => void this.refreshProvider().catch(() => this.connected.set(false)), 30000); return; }
    await this.refreshDashboard();
    this.events = new EventSource('/api/staff/events');
    this.events.onopen = () => this.connected.set(true);
    this.events.addEventListener('refresh', () => void this.refreshDashboard().catch(e => this.showError(e)));
    this.events.onerror = () => { this.connected.set(false); void this.api('/staff/errors', 'POST', { code: 'REALTIME_DISCONNECTED' }).catch(() => {}); };
    this.poll = setInterval(() => { void this.refreshDashboard().catch(() => this.connected.set(false)); void this.api('/staff/heartbeat','POST',{version:'0.1.0'}).catch(() => {}); }, 30000);
    await this.api('/staff/heartbeat','POST',{version:'0.1.0'});
  }
  async refreshDashboard() {
    if (this.refreshing) return; this.refreshing = true;
    try {
      const data = await this.api('/staff/dashboard'); this.dashboard.set(data);
      if (this.selectedTable()) this.selectedTable.set(data.tables.find((t: any) => t.id === this.selectedTable().id) || null);
      if (this.nav === 'menu') this.menu.set(await this.api('/staff/menu'));
    } finally { this.refreshing = false; }
  }
  async refreshProvider() { this.cafes.set(await this.api('/provider/cafes')); this.connected.set(true); }
  logout() { void this.run(async () => { await this.api('/auth/logout','POST',{}); this.user.set(null); this.dashboard.set(null); clearInterval(this.poll); this.events?.close(); this.nav = 'orders'; this.modal.set(null); }); }
  navigate(nav: Nav) { this.nav = nav; this.search = ''; this.error.set(''); void this.run(async () => {
    if (nav === 'menu') this.menu.set(await this.api('/staff/menu'));
    if (nav === 'settings') { this.settingsDraft = { name: this.dashboard().cafe.name, logo: this.dashboard().cafe.logo, currency: this.dashboard().cafe.currency, hours: this.dashboard().cafe.hours }; this.staff.set(await this.api('/staff/users')); }
  }); }
  updateOrder(order: any, status: string) { void this.run(async () => { await this.api(`/staff/orders/${order.id}`, 'PATCH', { status }); await this.refreshDashboard(); this.notify(`Pedido ${this.statusNames[status].toLowerCase()}.`); }); }
  attend(alert: any) { void this.run(async () => { await this.api(`/staff/alerts/${alert.id}`,'PATCH',{}); await this.refreshDashboard(); this.notify('Aviso atendido.'); }); }
  openAccount(table: any) { this.selectedTable.set(table); this.modal.set({ type: 'account' }); }
  get accountOrders(): any[] { return this.dashboard()?.orders.filter((o: any) => o.tableId === this.selectedTable()?.id && o.visitId === this.selectedTable()?.visitId && !['pending','rejected'].includes(o.status)) || []; }
  closeAccount() { void this.run(async () => {
    const table = this.selectedTable(); await this.api(`/staff/tables/${table.id}/close`,'POST',{ visitId: table.visitId });
    this.modal.set(null); await this.refreshDashboard(); this.notify(`Mesa ${table.label} cobrada y lista para recibir a alguien más.`);
  }); }
  addTable() { void this.run(async () => { await this.api('/staff/tables','POST',{ label: this.newTable }); this.newTable=''; await this.refreshDashboard(); this.notify('Mesa creada con su enlace único.'); }); }
  async copy(text: string) { try { await navigator.clipboard.writeText(text); this.notify('Enlace copiado para QR o NFC.'); } catch { this.showError(new Error('No se pudo copiar. Seleccioná el enlace y copialo manualmente.')); } }
  printQR() { window.print(); }
  openQR(table: any) { this.selectedTable.set(table); this.modal.set({ type: 'qr' }); }
  addCategory() { void this.run(async () => { await this.api('/staff/categories','POST',{ name: this.categoryName }); this.categoryName=''; this.menu.set(await this.api('/staff/menu')); this.notify('Categoría creada.'); }); }
  renameCategory(category: any) { void this.run(async () => { await this.api(`/staff/categories/${category.id}`,'PATCH',{ name: this.newCategoryNames[category.id] || category.name }); this.menu.set(await this.api('/staff/menu')); this.notify('Categoría actualizada.'); }); }
  editProduct(product?: any) {
    this.productDraft = product ? structuredClone(product) : { name: '', description: '', category_id: this.menu()?.categories[0]?.id || '', price: 0, available: true, stock: null, image: '', options: [] };
    this.productDraft.displayPrice = this.productDraft.price / 100;
    this.modal.set({ type: 'product' });
  }
  addOption() { this.productDraft.options.push({ name: '', stock: null, enabled: true }); }
  saveProduct() { void this.run(async () => {
    const p = this.productDraft;
    const payload = { category_id: p.category_id, name: p.name, description: p.description, price: Math.round(Number(p.displayPrice)*100), available: p.available, stock: p.stock === '' || p.stock === null ? null : Number(p.stock), image: p.image,
      options: p.options.map((o: any) => ({ ...(o.id ? { id: o.id } : {}), name: o.name, stock: o.stock === '' || o.stock === null ? null : Number(o.stock), enabled: o.enabled })) };
    await this.api(`/staff/products${p.id ? '/'+p.id : ''}`, p.id ? 'PUT' : 'POST', payload); this.modal.set(null); this.menu.set(await this.api('/staff/menu')); this.notify('La carta ya está actualizada.');
  }); }
  toggleAvailable(product: any) { void this.run(async () => { await this.api(`/staff/products/${product.id}`,'PUT',{ ...product, available: !product.available }); this.menu.set(await this.api('/staff/menu')); }); }
  saveSettings() { void this.run(async () => { await this.api('/staff/settings','PATCH',this.settingsDraft); await this.refreshDashboard(); this.notify('Configuración guardada.'); }); }
  addStaff() { void this.run(async () => { await this.api('/staff/users','POST',this.staffDraft); this.staffDraft={name:'',email:'',password:''}; this.staff.set(await this.api('/staff/users')); this.notify('Cuenta de personal creada.'); }); }
  support(enabled: boolean) { void this.run(async () => { await this.api('/staff/support','POST',{enabled}); await this.refreshDashboard(); this.notify(enabled ? 'Soporte técnico autorizado durante una hora.' : 'Autorización revocada.'); }); }
  get supportEnabled() { return this.dashboard()?.cafe.support_until && Date.parse(this.dashboard().cafe.support_until) > Date.now(); }
  registerCafe() { void this.run(async () => { await this.api('/provider/cafes','POST',this.newCafe); this.newCafe={name:'',email:'',password:''}; this.modal.set(null); await this.refreshProvider(); this.notify('Café creado. Su prueba de 30 días ya está activa.'); }); }
  changeLicense(cafe: any, action: string) { void this.run(async () => { await this.api(`/provider/cafes/${cafe.id}/license`,'PATCH',{ action, days: Number(this.licenseDays[cafe.id] || 30) }); this.modal.set(null); await this.refreshProvider(); this.notify('Licencia actualizada en el servidor.'); }); }
  openDiagnostics(cafe: any) { void this.run(async () => { this.diagnostics.set(await this.api(`/provider/cafes/${cafe.id}/diagnostics`)); this.modal.set({type:'diagnostics',cafe}); }); }
  async refreshPublic() {
    const data = await this.api(`/public/t/${this.token}`);
    const previous = this.publicMenu()?.table.visitId;
    this.publicMenu.set(data); this.connected.set(true);
    if (!this.pendingSend) this.cart.update(lines => refreshCartPrices(lines, data.products));
    if (previous && previous !== data.table.visitId) this.notify('La cuenta anterior se cerró. Esta mesa está lista para un nuevo pedido.');
    const loaded = [];
    for (const receipt of this.receipts().slice(0,10)) { try { loaded.push(await this.api(`/public/t/${this.token}/receipts/${receipt.receiptToken}`)); } catch { loaded.push(receipt); } }
    this.receipts.set(loaded); this.saveCart();
  }
  selectProduct(product: any) {
    if (this.pendingSend) { this.cartOpen.set(true); this.notify('Primero confirmá el envío pendiente.'); return; }
    this.qty=1; this.note=''; this.selectedOption=product.options.find((o: any) => o.enabled)?.id || '';
    this.modal.set({ type:'add', product });
  }
  get chosenPrice() { return this.modal()?.product?.price || 0; }
  addToCart() {
    const p = this.modal().product, option = p.options.find((o: any) => o.id === this.selectedOption);
    this.cart.update(lines => [...lines, { id: newId(), productId: p.id, productName: p.name, optionId: option?.id || null, optionName: option?.name || null, quantity: this.qty, note: this.note.trim(), unitPrice: this.chosenPrice }]);
    this.modal.set(null); this.saveCart(); this.notify('Agregado a tu pedido.');
  }
  removeLine(id: string) { if(this.busy() || this.pendingSend) return; this.cart.update(lines => lines.filter(l => l.id!==id)); this.saveCart(); }
  editCartLine(id: string, change: { quantity?: number; note?: string }) {
    this.cart.update(lines => changeCartLine(lines, id, change, this.busy() || !!this.pendingSend));
    this.saveCart();
  }
  sendOrder() { void this.run(async () => {
    if (!this.cart().length && !this.pendingSend) return;
    if (!this.pendingSend) this.pendingSend = { idempotencyKey: newId(), visitId: this.publicMenu().table.visitId, lines: this.cart().map(l => ({ productId: l.productId, optionId: l.optionId, quantity: l.quantity, note: l.note })) };
    this.saveCart();
    let result;
    try { result = await this.api(`/public/t/${this.token}/orders`,'POST',this.pendingSend); }
    catch(e: any) { if ([400,403,409].includes(e.status)) { this.pendingSend=null; this.saveCart(); await this.refreshPublic().catch(() => {}); } throw e; }
    this.receipts.update(list => [result, ...list.filter(r => r.id!==result.id)].slice(0,10));
    this.pendingSend=null; this.cart.set([]); this.cartOpen.set(false); this.saveCart(); await this.refreshPublic(); this.notify('¡Recibido en la central! El café confirmará tu pedido.');
  }); }
  call(kind: 'waiter'|'bill') { void this.run(async () => {
    if (!this.alertKey || this.alertKey.kind!==kind || this.alertKey.visitId!==this.publicMenu().table.visitId) this.alertKey={kind,key:newId(),visitId:this.publicMenu().table.visitId};
    await this.api(`/public/t/${this.token}/alerts`,'POST',{ kind, idempotencyKey:this.alertKey.key, visitId:this.alertKey.visitId });
    this.alertKey=null; this.notify(kind==='bill' ? 'Avisamos que querés la cuenta. Enseguida se acercan.' : 'Ya llamamos al mozo. Enseguida se acerca.');
  }); }
  private readStorage(key: string): any { try { return JSON.parse(localStorage.getItem(key)||'null'); } catch { return null; } }
  private saveCart() { try { localStorage.setItem(`mesa:${this.token}`, JSON.stringify({ cart:this.cart(),pending:this.pendingSend,receipts:this.receipts() })); } catch { /* La vista sigue operativa si el dispositivo bloquea el almacenamiento. */ } }
}
