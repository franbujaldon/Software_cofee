import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server/app.ts';
import { all, one, openDatabase, seed, type Table, type Product } from '../server/db.ts';

async function fixture(work: (ctx: any) => Promise<void>) {
  const db = openDatabase(':memory:'); seed(db,true);
  const app = createApp(db,{demo:true,publicUrl:'http://localhost:4200'});
  const server = app.listen(0,'127.0.0.1'); await once(server,'listening');
  const address = server.address() as {port:number}; const base=`http://127.0.0.1:${address.port}`;
  const api = async (path: string, method='GET', body?: any, cookie?: string) => {
    const response = await fetch(base+'/api'+path,{method,headers:{ ...(body===undefined?{}:{'Content-Type':'application/json'}),...(cookie?{cookie}:{}) },body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,data:response.headers.get('content-type')?.includes('json')?await response.json():await response.text(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  };
  const login = async (email='cafe@mesa.demo', password='CafeDemo2026!') => { const r=await api('/auth/login','POST',{email,password}); assert.equal(r.status,200); return r.cookie!; };
  const a=one<any>(db,"SELECT * FROM cafes WHERE name='Café Jacarandá'")!;
  const b=one<any>(db,"SELECT * FROM cafes WHERE name='Café del Parque'")!;
  const tables=all<Table>(db,'SELECT * FROM cafe_tables WHERE cafe_id=? ORDER BY label',a.id);
  const smoothie=one<Product>(db,"SELECT * FROM products WHERE cafe_id=? AND name='Licuado'",a.id)!;
  const strawberry=JSON.parse(smoothie.options).find((o:any)=>o.name==='Frutilla y durazno');
  const payload=(table=tables[0],quantity=1,note='uno sin azúcar')=>({idempotencyKey:randomUUID(),visitId:table.visit_id,lines:[{productId:smoothie.id,optionId:strawberry.id,quantity,note}]});
  const order=(input=payload(),table=tables[0])=>api(`/public/t/${table.token}/orders`,'POST',input);
  try { await work({db,api,login,a,b,tables,smoothie,strawberry,payload,order,base}); }
  finally { server.closeAllConnections(); await new Promise<void>(resolve=>server.close(()=>resolve())); db.close(); }
}

test('recorrido: Mesa 4, frutilla con nota, aceptación, aviso de cuenta y cierre',async()=>fixture(async({api,login,tables,payload,order})=>{
  const cookie=await login();
  const menu=await api(`/public/t/${tables[0].token}`); assert.equal(menu.data.table.label,'4'); assert.equal(menu.data.products.length,2);
  const sent=await order({...payload(tables[0],2),total:1}); assert.equal(sent.status,201); assert.equal(sent.data.total,840000); assert.equal(sent.data.currency,'ARS');
  assert.equal(sent.data.lines[0].optionName,'Frutilla y durazno'); assert.equal(sent.data.lines[0].note,'uno sin azúcar'); assert.equal(sent.data.lines[0].quantity,2);
  let d=(await api('/staff/dashboard','GET',undefined,cookie)).data; assert.equal(d.orders[0].id,sent.data.id); assert.equal(d.tables[0].total,0);
  for(const status of ['accepted','preparing','ready','delivered']) assert.equal((await api(`/staff/orders/${sent.data.id}`,'PATCH',{status},cookie)).status,200);
  const bill={idempotencyKey:randomUUID(),visitId:tables[0].visit_id,kind:'bill'};
  assert.equal((await api(`/public/t/${tables[0].token}/alerts`,'POST',bill)).status,201);
  d=(await api('/staff/dashboard','GET',undefined,cookie)).data; assert.equal(d.alerts[0].kind,'bill'); assert.equal(d.alerts[0].table_label,'4'); assert.equal(d.tables[0].total,840000);
  const payment=await api(`/staff/tables/${tables[0].id}/close`,'POST',{visitId:tables[0].visit_id},cookie); assert.equal(payment.status,200); assert.equal(payment.data.total,840000);
  d=(await api('/staff/dashboard','GET',undefined,cookie)).data; assert.equal(d.tables[0].total,0); assert.equal(d.tables[0].occupied,false); assert.equal(d.payments.length,1); assert.equal(d.alerts.length,0);
  assert.notEqual(d.tables[0].visitId,tables[0].visit_id);
  assert.equal((await api(`/staff/tables/${tables[0].id}/close`,'POST',{visitId:tables[0].visit_id},cookie)).data.id,payment.data.id);
}));

test('reintentos simultáneos crean una orden y descuentan stock una sola vez',async()=>fixture(async({api,login,db,tables,smoothie,strawberry,payload,order})=>{
  const cookie=await login(), input=payload(tables[0],2);
  const responses=await Promise.all(Array.from({length:8},()=>order(input)));
  assert.ok(responses.every((r:any)=>r.status===201)); assert.equal(new Set(responses.map((r:any)=>r.data.id)).size,1);
  const orderId=responses[0].data.id;
  const accepted=await Promise.all([api(`/staff/orders/${orderId}`,'PATCH',{status:'accepted'},cookie),api(`/staff/orders/${orderId}`,'PATCH',{status:'accepted'},cookie)]);
  assert.ok(accepted.every(r=>r.status===200));
  const options=JSON.parse(one<Product>(db,'SELECT * FROM products WHERE id=?',smoothie.id)!.options);
  assert.equal(options.find((o:any)=>o.id===strawberry.id).stock,10);
  assert.equal((await order({...input,lines:[{...input.lines[0],quantity:3}]})).status,409);
}));

test('última unidad: solo una de dos mesas puede aceptar el pedido',async()=>fixture(async({api,login,db,tables,smoothie,strawberry,payload,order})=>{
  const cookie=await login(), options=JSON.parse(smoothie.options); options.find((o:any)=>o.id===strawberry.id).stock=1;
  db.prepare('UPDATE products SET options=? WHERE id=?').run(JSON.stringify(options),smoothie.id);
  const first=await order(payload(tables[0]),tables[0]),second=await order(payload(tables[1]),tables[1]);
  assert.equal(first.status,201); assert.equal(second.status,201);
  const accepted=await Promise.all([api(`/staff/orders/${first.data.id}`,'PATCH',{status:'accepted'},cookie),api(`/staff/orders/${second.data.id}`,'PATCH',{status:'accepted'},cookie)]);
  assert.deepEqual(accepted.map(r=>r.status).sort(),[200,409]);
  assert.equal(JSON.parse(one<Product>(db,'SELECT * FROM products WHERE id=?',smoothie.id)!.options).find((o:any)=>o.id===strawberry.id).stock,0);
}));

test('agrega líneas de igual producto con notas distintas y agrega cantidades al validar stock',async()=>fixture(async({api,login,db,tables,smoothie,payload,order})=>{
  const cookie=await login(), input=payload(); input.lines.push({...input.lines[0],note:'con azúcar'});
  db.prepare('UPDATE products SET stock=1 WHERE id=?').run(smoothie.id);
  const sent=await order(input); assert.equal(sent.status,201); assert.equal(sent.data.lines.length,2); assert.notEqual(sent.data.lines[0].note,sent.data.lines[1].note);
  assert.equal((await api(`/staff/orders/${sent.data.id}`,'PATCH',{status:'accepted'},cookie)).status,409);
  assert.equal(one<Product>(db,'SELECT * FROM products WHERE id=?',smoothie.id)!.stock,1);
}));

test('aislamiento: el segundo café con Mesa 4 no lee ni modifica datos del primero',async()=>fixture(async({api,login,db,b,tables,smoothie,order})=>{
  const staffA=await login(), staffB=await login('parque@mesa.demo','ParqueDemo2026!'); const sent=await order();
  const bTable=one<Table>(db,"SELECT * FROM cafe_tables WHERE cafe_id=? AND label='4'",b.id)!;
  const bMenu=(await api(`/public/t/${bTable.token}`)).data;
  assert.notEqual(bTable.token,tables[0].token); assert.equal(bMenu.table.label,'4'); assert.equal(bMenu.cafe.name,'Café del Parque');
  assert.equal((await api('/staff/dashboard','GET',undefined,staffB)).data.orders.length,0);
  assert.equal((await api(`/staff/orders/${sent.data.id}`,'PATCH',{status:'accepted'},staffB)).status,404);
  assert.equal((await api(`/staff/tables/${tables[0].id}/close`,'POST',{visitId:tables[0].visit_id},staffB)).status,404);
  assert.equal((await api(`/staff/tables/${tables[0].id}/qr`,'GET',undefined,staffB)).status,404);
  assert.equal((await api(`/public/t/${bTable.token}/receipts/${sent.data.receiptToken}`)).status,404);
  assert.equal((await api(`/public/t/${bTable.token}/orders`,'POST',{idempotencyKey:randomUUID(),visitId:bTable.visit_id,lines:[{productId:smoothie.id,optionId:null,quantity:1,note:''}]})).status,400);
  const aMenu=(await api('/staff/menu','GET',undefined,staffA)).data;
  assert.equal((await api(`/staff/products/${smoothie.id}`,'PUT',aMenu.products.find((p:any)=>p.id===smoothie.id),staffB)).status,400);
  const exported=(await api('/staff/export','GET',undefined,staffB)).data; assert.equal(exported.orders.length,0); assert.equal(exported.cafe.id,b.id);
  assert.equal((await api('/provider/cafes','GET',undefined,staffB)).status,403); assert.equal((await api('/staff/dashboard')).status,401);
  assert.equal((await api('/staff/dashboard','GET',undefined,staffA)).data.orders[0].status,'pending');
}));

test('la carta pública no expone credenciales, stock interno, otros enlaces ni pedidos',async()=>fixture(async({api,tables,order})=>{
  await order(); const data=(await api(`/public/t/${tables[0].token}`)).data;
  for(const field of ['cafe_id','password','password_hash','orders','users','support_until','token','stock']) assert.equal(JSON.stringify(data).includes(`"${field}"`),false,field);
  assert.equal((await api('/public/t/no-es-un-token')).status,404);
}));

test('los snapshots conservan precio, opción y moneda después de editar la carta',async()=>fixture(async({api,login,db,smoothie,order})=>{
  const cookie=await login(), sent=await order();
  const p=(await api('/staff/menu','GET',undefined,cookie)).data.products.find((p:any)=>p.id===smoothie.id); p.price=999999; p.options[1].name='Frutilla nueva';
  assert.equal((await api(`/staff/products/${p.id}`,'PUT',p,cookie)).status,200);
  db.prepare("UPDATE cafes SET currency='USD' WHERE id=?").run(smoothie.cafe_id);
  const d=(await api('/staff/dashboard','GET',undefined,cookie)).data;
  assert.equal(d.orders[0].total,420000); assert.equal(d.orders[0].lines[0].optionName,'Frutilla y durazno'); assert.equal(d.orders[0].currency,'ARS');
}));

for(const state of ['expired','suspended']) test(`licencia ${state}: bloquea nuevos pedidos y permite cerrar cuentas y exportar`,async()=>fixture(async({api,login,db,a,tables,payload,order})=>{
  const cookie=await login(), sent=await order();
  await api(`/staff/orders/${sent.data.id}`,'PATCH',{status:'accepted'},cookie);
  if(state==='expired') db.prepare('UPDATE cafes SET license_expires_at=? WHERE id=?').run('2020-01-01T00:00:00.000Z',a.id);
  else db.prepare("UPDATE cafes SET license_status='suspended' WHERE id=?").run(a.id);
  assert.equal((await order(payload())).status,403);
  const menu=(await api(`/public/t/${tables[0].token}`)).data; assert.equal(menu.license.canOrder,false); assert.equal(menu.license.status,state);
  assert.equal((await api(`/public/t/${tables[0].token}/alerts`,'POST',{visitId:tables[0].visit_id,idempotencyKey:randomUUID(),kind:'bill'})).status,201);
  assert.equal((await api('/staff/categories','POST',{name:'Nueva'},cookie)).status,403);
  assert.equal((await api('/staff/export','GET',undefined,cookie)).status,200);
  const closed=await api(`/staff/tables/${tables[0].id}/close`,'POST',{visitId:tables[0].visit_id},cookie); assert.equal(closed.status,200); assert.equal(closed.data.total,420000);
}));

test('el cierre exige resolver pendientes e impide pedidos de una visita anterior',async()=>fixture(async({api,login,tables,payload,order})=>{
  const cookie=await login(), sent=await order();
  assert.equal((await api(`/staff/tables/${tables[0].id}/close`,'POST',{visitId:tables[0].visit_id},cookie)).status,409);
  await api(`/staff/orders/${sent.data.id}`,'PATCH',{status:'accepted'},cookie);
  await api(`/staff/tables/${tables[0].id}/close`,'POST',{visitId:tables[0].visit_id},cookie);
  assert.equal((await order(payload())).status,409);
  assert.equal((await api(`/staff/orders/${sent.data.id}`,'PATCH',{status:'accepted'},cookie)).status,409);
}));

test('gestión: categorías, producto simple, opciones, stock y usuarios propios',async()=>fixture(async({api,login})=>{
  const cookie=await login(), category=(await api('/staff/categories','POST',{name:'Pastelería'},cookie)).data.id;
  const p={category_id:category,name:'Cookie',description:'Con chocolate',price:180000,available:true,stock:5,image:'',options:[]};
  const created=await api('/staff/products','POST',p,cookie); assert.equal(created.status,200);
  assert.equal((await api(`/staff/products/${created.data.id}`,'PUT',{...p,available:false,stock:0},cookie)).status,200);
  assert.equal((await api(`/staff/categories/${category}`,'PATCH',{name:'Dulces'},cookie)).status,200);
  assert.equal((await api('/staff/users','POST',{name:'Ana',email:'ana@example.com',password:'UnaClaveDePrueba2026!'},cookie)).status,201);
  const ana=await login('ana@example.com','UnaClaveDePrueba2026!'); assert.equal((await api('/staff/menu','GET',undefined,ana)).data.products.length,3);
  assert.equal((await api('/staff/tables','POST',{label:'12'},ana)).status,201);
  assert.equal((await api('/staff/tables','POST',{label:'12'},ana)).status,409);
}));

test('proveedor: alta, prueba persistente, activación, prórroga y suspensión',async()=>fixture(async({api,login,db})=>{
  const provider=await login('proveedor@mesa.demo','ProveedorDemo2026!');
  const result=await api('/provider/cafes','POST',{name:'Nuevo café',email:'nuevo@example.com',password:'UnaClaveDePrueba2026!'},provider); assert.equal(result.status,201);
  let cafe=(await api('/provider/cafes','GET',undefined,provider)).data.find((c:any)=>c.id===result.data.id);
  assert.equal(cafe.license.status,'trial'); assert.equal(cafe.license.daysRemaining,30);
  const trialDate=cafe.trial_started_at,expires=cafe.license_expires_at; seed(db,true);
  assert.equal(one<any>(db,'SELECT * FROM cafes WHERE id=?',cafe.id)!.license_expires_at,expires);
  await api(`/provider/cafes/${cafe.id}/license`,'PATCH',{action:'activate',days:30},provider);
  await api(`/provider/cafes/${cafe.id}/license`,'PATCH',{action:'extend',days:10},provider);
  cafe=(await api('/provider/cafes','GET',undefined,provider)).data.find((c:any)=>c.id===result.data.id); assert.equal(cafe.license.status,'active'); assert.equal(cafe.license.daysRemaining,40); assert.equal(cafe.trial_started_at,trialDate);
  await api(`/provider/cafes/${cafe.id}/license`,'PATCH',{action:'suspend'},provider);
  assert.equal(one<any>(db,'SELECT * FROM cafes WHERE id=?',cafe.id)!.license_status,'suspended');
  assert.equal((await api('/staff/dashboard','GET',undefined,provider)).status,403);
}));

test('soporte: autorización por una hora, auditoría y revocación efectiva',async()=>fixture(async({api,login,db,a})=>{
  const cookie=await login(),provider=await login('proveedor@mesa.demo','ProveedorDemo2026!');
  assert.equal((await api(`/provider/cafes/${a.id}/diagnostics`,'GET',undefined,provider)).status,403);
  await api('/staff/heartbeat','POST',{},cookie); await api('/staff/errors','POST',{code:'REALTIME_DISCONNECTED'},cookie);
  assert.equal((await api('/staff/support','POST',{enabled:true},cookie)).status,200);
  const diag=await api(`/provider/cafes/${a.id}/diagnostics`,'GET',undefined,provider); assert.equal(diag.status,200); assert.equal(diag.data.central.version,'0.1.0'); assert.equal(diag.data.errors[0].code,'REALTIME_DISCONNECTED'); assert.equal(diag.data.orders,undefined);
  assert.ok(one(db,"SELECT * FROM audit WHERE cafe_id=? AND action='support.diagnostics.read'",a.id));
  await api('/staff/support','POST',{enabled:false},cookie);
  assert.equal((await api(`/provider/cafes/${a.id}/diagnostics`,'GET',undefined,provider)).status,403);
}));

test('tiempo real: la central recibe un evento SSE cuando entra un pedido',async()=>fixture(async({api,login,base,order})=>{
  const cookie=await login(), controller=new AbortController();
  const response=await fetch(base+'/api/staff/events',{headers:{cookie},signal:controller.signal});
  assert.equal(response.headers.get('content-type')?.startsWith('text/event-stream'),true);
  const reader=response.body!.getReader(); await reader.read();
  await order();
  const timeout=setTimeout(()=>controller.abort(),3000);
  try{ const result=await reader.read(); assert.match(new TextDecoder().decode(result.value),/event: refresh/); }
  finally{clearTimeout(timeout);controller.abort();await reader.cancel().catch(()=>{});}
}));

test('seguridad: origen ajeno, contraseña incorrecta y transiciones inválidas',async()=>fixture(async({api,login,base,order})=>{
  assert.equal((await api('/auth/login','POST',{email:'cafe@mesa.demo',password:'incorrecta'})).status,401);
  const cookie=await login(),sent=await order();
  assert.equal((await api(`/staff/orders/${sent.data.id}`,'PATCH',{status:'ready'},cookie)).status,409);
  const response=await fetch(base+'/api/staff/categories',{method:'POST',headers:{cookie,origin:'https://ajeno.example','Content-Type':'application/json'},body:JSON.stringify({name:'Malicioso'})}); assert.equal(response.status,403);
  await api('/auth/logout','POST',{},cookie); assert.equal((await api('/staff/dashboard','GET',undefined,cookie)).status,401);
}));

test('stock de producto simple: última unidad se descuenta una sola vez',async()=>fixture(async({api,login,db,a,tables})=>{
  const cookie=await login(),p=one<Product>(db,"SELECT * FROM products WHERE cafe_id=? AND name='Submarino'",a.id)!;
  db.prepare('UPDATE products SET stock=1 WHERE id=?').run(p.id);
  const sent=await Promise.all(tables.map((t:Table)=>api(`/public/t/${t.token}/orders`,'POST',{idempotencyKey:randomUUID(),visitId:t.visit_id,lines:[{productId:p.id,optionId:null,quantity:1,note:''}]})));
  const accepted=await Promise.all(sent.map(r=>api(`/staff/orders/${r.data.id}`,'PATCH',{status:'accepted'},cookie)));
  assert.deepEqual(accepted.map(r=>r.status).sort(),[200,409]);assert.equal(one<Product>(db,'SELECT * FROM products WHERE id=?',p.id)!.stock,0);
}));

test('aceptación atómica: un faltante revierte los otros descuentos y conserva pendiente',async()=>fixture(async({api,login,db,a,tables,smoothie,strawberry,payload,order})=>{
  const cookie=await login(),p=one<Product>(db,"SELECT * FROM products WHERE cafe_id=? AND name='Submarino'",a.id)!;
  const input=payload();input.lines.unshift({productId:p.id,optionId:null,quantity:1,note:''});
  const sent=await order(input);assert.equal(sent.status,201);
  const options=JSON.parse(smoothie.options);options.find((o:any)=>o.id===strawberry.id).stock=0;
  db.prepare('UPDATE products SET options=? WHERE id=?').run(JSON.stringify(options),smoothie.id);
  assert.equal((await api(`/staff/orders/${sent.data.id}`,'PATCH',{status:'accepted'},cookie)).status,409);
  assert.equal(one<Product>(db,'SELECT * FROM products WHERE id=?',p.id)!.stock,20);
  assert.equal((await api('/staff/dashboard','GET',undefined,cookie)).data.orders[0].status,'pending');
}));

test('producto oculto se omite y opción deshabilitada no puede pedirse',async()=>fixture(async({api,login,tables,smoothie,payload,order})=>{
  const cookie=await login(),p=(await api('/staff/menu','GET',undefined,cookie)).data.products.find((p:any)=>p.id===smoothie.id);
  p.options[1].enabled=false;
  await api(`/staff/products/${p.id}`,'PUT',p,cookie);
  assert.equal((await order(payload())).status,409);
  p.available=false;await api(`/staff/products/${p.id}`,'PUT',p,cookie);
  const menu=(await api(`/public/t/${tables[0].token}`)).data;
  assert.equal(menu.products.some((p:any)=>p.id===smoothie.id),false);
}));

test('variedades completas comparten precio, conservan su stock y no aceptan adicionales',async()=>fixture(async({api,login,tables,smoothie})=>{
  const cookie=await login();
  const p=(await api('/staff/menu','GET',undefined,cookie)).data.products.find((p:any)=>p.id===smoothie.id);
  assert.deepEqual(p.options.map((o:any)=>o.name),['Banana','Frutilla y durazno','Mango']);
  // Un cliente anterior puede enviar este campo: el servidor lo descarta.
  p.options.forEach((option:any)=>option.priceDelta=999999);
  assert.equal((await api(`/staff/products/${p.id}`,'PUT',p,cookie)).status,200);
  const menu=(await api(`/public/t/${tables[0].token}`)).data;
  const product=menu.products.find((p:any)=>p.id===smoothie.id);
  assert.ok(product.options.every((o:any)=>o.priceDelta===undefined));
  const sent=await api(`/public/t/${tables[0].token}/orders`,'POST',{
    idempotencyKey:randomUUID(),visitId:tables[0].visit_id,
    lines:product.options.map((o:any)=>({productId:product.id,optionId:o.id,quantity:1,note:o.name}))
  });
  assert.equal(sent.status,201);assert.equal(sent.data.total,1260000);
  assert.ok(sent.data.lines.every((line:any)=>line.unitPrice===420000));
  await api(`/staff/orders/${sent.data.id}`,'PATCH',{status:'accepted'},cookie);
  const updated=(await api('/staff/menu','GET',undefined,cookie)).data.products.find((p:any)=>p.id===smoothie.id);
  assert.deepEqual(updated.options.map((o:any)=>o.stock),[14,11,7]);
}));
