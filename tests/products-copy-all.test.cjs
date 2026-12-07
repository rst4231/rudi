const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const app=fs.readFileSync('public/app.js','utf8');
const html=fs.readFileSync('public/index.html','utf8');
const code=app.slice(app.indexOf('      function productsCopyLine('),app.indexOf('      function productIconButton('));
test('copy all includes checked items but not history; one comma-separated line',async()=>{
 const state={items:[{text:' Молоко ',checked:true},{text:'Яйца'},{text:'Хлеб\nцельнозерновой'},{text:''}],history:[{text:'Старый товар'}]};
 let copied='',reset;
 const label={textContent:'Копировать всё'},button={disabled:false,querySelector:()=>label,classList:{toggle(){},remove(){}}};
 const f=new Function('window','copySmartSaveText','tg','setTimeout','clearTimeout',code+'return {productsCopyLine,copyAllProducts}')({RUDI_PRODUCTS_CURRENT:state},async text=>{copied=text;return true},null,fn=>{reset=fn;return 1},()=>{});
 assert.equal(f.productsCopyLine([]),'');
 await f.copyAllProducts(button);assert.equal(copied,'Молоко, Яйца, Хлеб цельнозерновой');assert.equal(label.textContent,'Скопировано');
 reset();assert.equal(label.textContent,'Копировать всё');
 state.items=[{text:'Сыр'}];await f.copyAllProducts(button);assert.equal(copied,'Сыр');
 button.disabled=true;state.items=[{text:'Рис'}];await f.copyAllProducts(button);assert.equal(copied,'Сыр');
});
test('button is wired to the current basket and starts disabled',()=>{
 assert.match(html,/id="productsCopyAll"[^>]+disabled/);
 assert.ok(app.includes('copyAll.addEventListener(\'click\',()=>copyAllProducts(copyAll))'));
 assert.ok(app.includes('copyAll.disabled=!productsCopyLine(items)'));
});
