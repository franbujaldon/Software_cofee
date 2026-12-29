import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { one, openDatabase, seed } from '../server/db.ts';

test('persistencia y recuperación: reiniciar o restaurar conserva prueba, licencia y cuenta',()=>{
  const directory=mkdtempSync(join(tmpdir(),'mesa-recovery-'));
  const source=join(directory,'source.sqlite'),copy=join(directory,'backup.sqlite');
  try{
    let db=openDatabase(source);seed(db,true);
    const cafe=one<any>(db,"SELECT * FROM cafes WHERE name='Café Jacarandá'")!;
    db.prepare("UPDATE cafes SET license_status='suspended',license_expires_at='2020-01-01T00:00:00.000Z' WHERE id=?").run(cafe.id);
    const table=one<any>(db,'SELECT * FROM cafe_tables WHERE cafe_id=? LIMIT 1',cafe.id)!;
    db.prepare('INSERT INTO orders VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run('test-order',cafe.id,table.id,table.visit_id,table.label,cafe.created_at,cafe.created_at,'accepted',450000,'ARS','[]','test-key','test-hash','test-receipt');
    db.close();
    db=openDatabase(source);seed(db,true);
    assert.equal(one<any>(db,'SELECT * FROM cafes WHERE id=?',cafe.id)!.license_status,'suspended');
    db.close();
    const output=execFileSync(process.execPath,['--import','tsx',resolve('server/backup.ts'),copy],{env:{...process.env,DATABASE_PATH:source},encoding:'utf-8'});
    assert.match(output,/verificado/);
    const restored=openDatabase(copy);seed(restored,true);
    try{
      const record=one<any>(restored,'SELECT * FROM cafes WHERE id=?',cafe.id)!;
      assert.equal(record.trial_started_at,cafe.trial_started_at);assert.equal(record.license_expires_at,'2020-01-01T00:00:00.000Z');assert.equal(record.license_status,'suspended');
      assert.equal(one<any>(restored,"SELECT * FROM orders WHERE id='test-order'")!.total,450000);
      assert.equal(one<any>(restored,'PRAGMA integrity_check')!.integrity_check,'ok');
    }finally{restored.close();}
    assert.throws(()=>execFileSync(process.execPath,['--import','tsx',resolve('server/backup.ts'),copy],{env:{...process.env,DATABASE_PATH:source},stdio:'ignore'}));
  }finally{
    const root=resolve(tmpdir())+requireSeparator();
    if(!resolve(directory).startsWith(root)||!directory.includes('mesa-recovery-')) throw new Error('Ruta temporal inesperada.');
    rmSync(directory,{recursive:true,force:true});
  }
});
function requireSeparator(){return process.platform==='win32'?'\\':'/';}

test('migración de variedades: elimina adicionales y conserva stock, identificadores y pedidos anteriores',()=>{
  const directory=mkdtempSync(join(tmpdir(),'mesa-recovery-'));
  const source=join(directory,'legacy.sqlite');
  let db: ReturnType<typeof openDatabase>|undefined;
  try{
    db=openDatabase(source);seed(db,true);
    const product=one<any>(db,"SELECT * FROM products WHERE name='Licuado' LIMIT 1")!;
    const table=one<any>(db,'SELECT * FROM cafe_tables WHERE cafe_id=? LIMIT 1',product.cafe_id)!;
    const before=JSON.parse(product.options);
    const legacy=before.map((option:any,index:number)=>({...option,name:['Banana','Frutilla','Mixto'][index],priceDelta:[0,30000,50000][index]}));
    legacy[1].stock=3;legacy[2].enabled=false;
    db.prepare('UPDATE products SET options=? WHERE id=?').run(JSON.stringify(legacy),product.id);
    const snapshot=JSON.stringify([{productId:product.id,productName:'Licuado',optionId:legacy[1].id,optionName:'Frutilla',quantity:2,note:'Uno sin azúcar',unitPrice:450000,subtotal:900000}]);
    db.prepare('INSERT INTO orders VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run('historical',product.cafe_id,table.id,table.visit_id,table.label,'2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z','accepted',900000,'ARS',snapshot,'historical-key','historical-hash','historical-receipt');
    db.exec('PRAGMA user_version=1');db.close();db=undefined;
    db=openDatabase(source);
    const migrated=JSON.parse(one<any>(db,'SELECT * FROM products WHERE id=?',product.id)!.options);
    assert.deepEqual(migrated.map((o:any)=>o.name),['Banana','Frutilla y durazno','Mango']);
    assert.deepEqual(migrated.map((o:any)=>o.id),before.map((o:any)=>o.id));
    assert.equal(migrated[1].stock,3);assert.equal(migrated[2].enabled,false);
    assert.ok(migrated.every((o:any)=>o.priceDelta===undefined));
    const historical=one<any>(db,"SELECT * FROM orders WHERE id='historical'")!;
    assert.equal(historical.lines,snapshot);assert.equal(historical.total,900000);assert.equal(historical.status,'accepted');
    assert.equal(one<any>(db,'PRAGMA user_version')!.user_version,2);
    db.close();db=openDatabase(source);
    assert.equal(one<any>(db,'SELECT * FROM products WHERE id=?',product.id)!.options,JSON.stringify(migrated));
  }finally{
    db?.close();
    if(!resolve(directory).startsWith(resolve(tmpdir())+requireSeparator())||!directory.includes('mesa-recovery-'))throw new Error('Ruta temporal inesperada.');
    rmSync(directory,{recursive:true,force:true});
  }
});
