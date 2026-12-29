import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeCartLine, refreshCartPrices, type CartLine } from '../src/cart.ts';

const original: CartLine[] = [
  {id:'a',productId:'licuado',productName:'Licuado',optionId:'banana',optionName:'Banana',quantity:1,note:'Sin azúcar',unitPrice:420000},
  {id:'b',productId:'licuado',productName:'Licuado',optionId:'mango',optionName:'Mango',quantity:2,note:'Bien frío',unitPrice:420000}
];
test('carrito: editar cantidad y notas actualiza solo la línea elegida',()=>{
  const lines=changeCartLine(original,'a',{quantity:3,note:'Uno sin azúcar'},false);
  assert.equal(lines[0].quantity,3);assert.equal(lines[0].note,'Uno sin azúcar');
  assert.equal(lines[0].unitPrice*lines[0].quantity,1260000);
  assert.equal(lines.reduce((sum,line)=>sum+line.unitPrice*line.quantity,0),2100000);
  assert.equal(lines[0].id,'a');assert.equal(lines[0].optionId,'banana');
  assert.equal(lines[1],original[1]);assert.equal(original[0].quantity,1);
});
test('carrito: un envío pendiente conserva sus cantidades y notas para reintentarlo',()=>{
  assert.equal(changeCartLine(original,'a',{quantity:3,note:'Otra nota'},true),original);
});
test('carrito: limita cantidades a enteros de 1 a 50 y notas a 300 caracteres',()=>{
  for(const quantity of [0,-1,51,1.5,NaN]) assert.equal(changeCartLine(original,'a',{quantity},false),original);
  assert.equal(changeCartLine(original,'a',{note:'x'.repeat(301)},false)[0].note.length,300);
  assert.equal(changeCartLine(original,'a',{note:''},false)[0].note,'');
});
test('carrito guardado: actualiza el precio común sin perder cantidades, notas ni líneas separadas',()=>{
  const saved=original.map(line=>({...line,unitPrice:450000}));
  const result=refreshCartPrices(saved,[{id:'licuado',name:'Licuado',price:420000,options:[{id:'banana',name:'Banana'},{id:'mango',name:'Mango'}]}]);
  assert.equal(result.length,2);assert.deepEqual(result.map(line=>line.unitPrice),[420000,420000]);
  assert.deepEqual(result.map(line=>line.note),original.map(line=>line.note));
  assert.deepEqual(result.map(line=>line.quantity),[1,2]);
});
