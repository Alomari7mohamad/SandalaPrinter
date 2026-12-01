// فحص الفئات بثلاثة مستويات وصور الكتالوج على التطبيق الفعلي، بقاعدة بيانات مؤقتة.
import {spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import net from 'node:net';
const root=mkdtempSync(join(tmpdir(),'sandala-levels-'));
mkdirSync(join(root,'data'));
const db=new DatabaseSync(join(root,'data','oh-printer-manager.db'));
db.exec("CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); INSERT INTO app_settings (key,value) VALUES ('migration.legacyInventoryRecoveryVersion','1')");
db.close();
const port=await new Promise(resolve=>{const server=net.createServer();server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(()=>resolve(port));});});
const child=spawn('node_modules/electron/dist/electron.exe',['.'],{env:{...process.env,SANDALA_USER_DATA_PATH:root,ELECTRON_REMOTE_DEBUGGING_PORT:String(port)},windowsHide:true,stdio:['ignore','ignore','inherit']});
let socket;
try {
 let page;
 for(let i=0;i<100&&!page;i++){
  try{page=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page'&&t.url.includes('index.html'));}catch{}
  if(!page)await new Promise(r=>setTimeout(r,250));
 }
 if(!page)throw Error('Renderer not found');
 socket=new WebSocket(page.webSocketDebuggerUrl);
 await new Promise((ok,fail)=>{socket.addEventListener('open',ok,{once:true});socket.addEventListener('error',fail,{once:true});});
 await new Promise(r=>setTimeout(r,1500));
 let sequence=0;
 const send=(method,params)=>new Promise((resolve,reject)=>{
  const id=++sequence;
  const timer=setTimeout(()=>{socket.removeEventListener('message',onMessage);reject(Error('CDP timeout'));},45000);
  const onMessage=event=>{const data=JSON.parse(event.data);if(data.id===id){clearTimeout(timer);socket.removeEventListener('message',onMessage);if(data.error)reject(Error(JSON.stringify(data.error)));else resolve(data.result);}};
  socket.addEventListener('message',onMessage);socket.send(JSON.stringify({id,method,params}));
 });
 const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);return r.result.value;};
 const wait=async (expression,label=expression)=>{for(let i=0;i<150;i++){if(await ev('Boolean('+expression+')'))return;await new Promise(r=>setTimeout(r,80));}throw Error('Timed out: '+label);};
 const find=(selector,text)=>"[...document.querySelectorAll("+JSON.stringify(selector)+")].find(e=>e.innerText.includes("+JSON.stringify(text)+"))";
 const setValue=(selector,value)=>ev(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));})()`);
 const shot=async name=>{const r=await send('Page.captureScreenshot',{format:'png'});const path=join(root,name+'.png');writeFileSync(path,Buffer.from(r.data,'base64'));console.log('SCREENSHOT='+path);};

 // 1) فئتان رئيسية وثانوية عبر الواجهة البرمجية، ثم فئة فرعية من صفحة التصنيفات نفسها.
 const f=await ev(`(async()=>{
  const api=window.desktopApi;
  const main=await api.catalog.saveCategory({nameAr:'شوادر وإعلانات تجريبية',itemType:'SERVICE'});
  const boards=await api.catalog.saveCategory({nameAr:'لوحات إعلانية',itemType:'SERVICE',parentId:main.id});
  const banners=await api.catalog.saveCategory({nameAr:'شوادر قماش',itemType:'SERVICE',parentId:main.id});
  return {main:main.id,boards:boards.id,banners:banners.id};
 })()`);
 await ev("location.hash='/categories'");
 await wait(find('.catalog-type-tabs button','الخدمات'));
 await ev(find('.catalog-type-tabs button','الخدمات')+'.click()');
 await wait(find('.category-tree-table tr','لوحات إعلانية'));
 await ev(find('.category-tree-table tr','لوحات إعلانية')+".querySelector('.add-subcategory-button').click()");
 await wait("document.querySelector('#category-name')");
 if(await ev("document.querySelector('select[name=parentCategory]').value")!==f.boards)throw Error('Sub-category dialog did not preselect the secondary parent');
 if(!await ev("document.querySelector('.category-level-hint').innerText.includes('فئة فرعية')"))throw Error('Level hint missing');
 await setValue('#category-name','لوحات ديبوند');
 await ev(find('.dialog-actions button','إضافة التصنيف')+'.click()');
 await wait(find('.category-tree-table tr.category-level-3','لوحات ديبوند'),'third-level row');
 const order=await ev("[...document.querySelectorAll('.category-tree-table tbody tr')].map(r=>r.querySelector('b')?.innerText).filter(Boolean)");
 const iMain=order.indexOf('شوادر وإعلانات تجريبية'),iBoards=order.indexOf('لوحات إعلانية'),iDibond=order.indexOf('لوحات ديبوند'),iBanners=order.indexOf('شوادر قماش');
 if(!(iMain<iBoards&&iBoards<iDibond&&iDibond<iBanners))throw Error('Tree order wrong: '+JSON.stringify(order));
 if(await ev(find('.category-tree-table tr.category-level-3','لوحات ديبوند')+".querySelector('.add-subcategory-button')"))throw Error('Fourth level must not be offered');
 await ev(find('.category-tree-table tr','لوحات ديبوند')+".scrollIntoView({block:'center'})");
 await shot('categories-three-levels');

 // 2) عنصر في الفئة الفرعية وآخر في الثانوية مباشرة.
 await ev(`(async()=>{
  const api=window.desktopApi;
  const cats=await api.catalog.listCategories();
  const dibond=cats.find(c=>c.nameAr==='لوحات ديبوند');
  const base={nameHe:null,paperType:null,size:null,colorMode:null,coverage:null,unit:'قطعة',itemType:'SERVICE',supplierId:null,reorderPoint:1,minimumOrderQuantity:1,costType:'PER_UNIT',unitCost:10,costBatchSize:null,active:true,notes:null};
  const a=await api.catalog.saveService({...base,code:'DIBOND_3MM',nameAr:'لوحة ديبوند 3 ملم',categoryId:dibond.id});
  const b=await api.catalog.saveService({...base,code:'BOARD_GENERAL',nameAr:'لوحة إعلانية عامة',categoryId:${JSON.stringify(f.boards)}});
  for(const s of [a,b]) await api.pricing.saveRule({serviceId:s.id,ruleType:'UNIT_PRICE',exactQuantity:null,minQuantity:1,maxQuantity:null,fixedPrice:null,unitPrice:50,priority:10,active:true});
 })()`);

 // 3) شاشة الطلب: رئيسية ← ثانوية ← فرعية، مع الصور.
 await ev("location.hash='/new-order'");
 await wait("document.querySelector('.pos-category-tile')");
 await wait("[...document.querySelectorAll('.pos-category-tile .pos-category-icon.has-image img')].filter(i=>i.complete&&i.naturalWidth>0).length>=3",'product category images loaded');
 await ev(find('.pos-type-tabs button','الخدمات')+'.click()');
 await wait(find('.pos-category-tile','شوادر وإعلانات تجريبية'));
 await ev(find('.pos-category-tile','شوادر وإعلانات تجريبية')+'.click()');
 await wait(find('.pos-subcategory-chips button','لوحات إعلانية'));
 await ev(find('.pos-subcategory-chips button','لوحات إعلانية')+'.click()');
 await wait("document.querySelector('.pos-tertiary-chips')",'tertiary chips');
 if(await ev("document.querySelectorAll('.pos-product-tile').length")!==2)throw Error('Secondary should list both items');
 await ev(find('.pos-tertiary-chips button','لوحات ديبوند')+'.click()');
 await wait("document.querySelectorAll('.pos-product-tile').length===1 && document.querySelector('.pos-product-tile').innerText.includes('ديبوند')");
 await ev(find('.pos-tertiary-chips button','عام')+'.click()');
 await wait("document.querySelectorAll('.pos-product-tile').length===1 && document.querySelector('.pos-product-tile').innerText.includes('عامة')");
 await ev(find('.pos-tertiary-chips button','لوحات ديبوند')+'.click()');
 await wait("document.querySelectorAll('.pos-product-tile').length===1");
 await ev("document.querySelector('.pos-product-tile').click()");
 await wait("document.querySelectorAll('.pos-line').length===1 && !document.querySelector('.pos-line.pending') && document.querySelector('.pos-pay-button b').textContent==='50 ₪'");
 await shot('new-order-three-levels');

 // كمية عشرية مكتوبة (سعر المتر 50): 3.2 ← 160، والأزرار تغيّر الآحاد فقط.
 const typeQuantity=async text=>{await ev(`(()=>{const input=document.querySelector('.pos-stepper input');input.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(text)});input.dispatchEvent(new Event('input',{bubbles:true}));input.blur();})()`);};
 const settled=(quantity,total)=>`document.querySelector('.pos-stepper input').value==='${quantity}' && !document.querySelector('.pos-line.pending') && document.querySelector('.pos-line-total b')?.textContent.startsWith('${total}')`;
 await typeQuantity('3.2');
 await wait(settled('3.2','160'),'typed 3.2 -> 160');
 await ev("document.querySelector('.pos-stepper button[aria-label=\"زيادة\"]').click()");
 await wait(settled('4.2','210'),'plus keeps fraction 4.2 -> 210');
 await ev("document.querySelector('.pos-stepper button[aria-label=\"إنقاص\"]').click()");
 await wait(settled('3.2','160'),'minus keeps fraction 3.2');
 await typeQuantity('3,25');
 await wait(settled('3.25','162.5'),'comma decimal 3,25 -> 162.50');
 if(await ev("document.querySelector('.pos-pay-button b').textContent")!=='162 ₪')throw Error('Payable total should round down to 162');
 await typeQuantity('0.5');
 await wait("document.querySelector('.pos-stepper button[aria-label=\"إنقاص\"]').disabled || document.querySelector('.alert.error')",'minus disabled under one unit or price rule message');
 await shot('new-order-decimal-quantity');
 await wait(settled('3.25','162.5'),'invalid quantity keeps previous 3.25');
 await ev("document.querySelector('.pos-pay-button').click()");
 await wait("document.querySelector('.success-alert')",'decimal order saved');
 const saved=await ev("(async()=>{const rows=await window.desktopApi.orders.list({});const o=await window.desktopApi.orders.get(rows[0].id);return {total:o.total,quantity:o.items?.[0]?.quantity}})()");
 if(saved.total!==162||saved.quantity!==3.25)throw Error('Decimal order not persisted: '+JSON.stringify(saved));

 // 4) المنتجات تعرض صور الموقع.
 await ev(find('.pos-type-tabs button','المنتجات')+'.click()');
 await wait("document.querySelector('.pos-category-tile')");
 await ev("document.querySelector('.pos-category-tile').click()");
 await wait("document.querySelector('.pos-product-tile')");
 await wait("[...document.querySelectorAll('.pos-product-tile .pos-product-image.has-image img')].some(i=>i.complete&&i.naturalWidth>0)",'product images');
 await shot('new-order-product-images');

 // 5) نافذة تعديل الخدمة تعرض المسار الكامل وتسمح بالفئة الفرعية.
 await ev("location.hash='/services'");
 await wait(find('tbody tr','لوحة ديبوند 3 ملم'));
 await ev(find('tbody tr','لوحة ديبوند 3 ملم')+".querySelector('button').click()");
 await wait("document.querySelector('select[name=subCategory]')",'sub-category select');
 const path=await ev("({main:document.querySelector('select[name=mainCategory]').value,secondary:document.querySelector('select[name=secondaryCategory]').value,sub:document.querySelector('select[name=subCategory] option:checked').textContent})");
 if(path.main!==f.main||path.secondary!==f.boards||path.sub!=='لوحات ديبوند')throw Error('Service dialog path wrong: '+JSON.stringify(path));
 await shot('service-dialog-sub-category');
 // فلترة صفحة الخدمات بالفئة الثانوية تشمل عناصر الفئة الفرعية.
 await ev("document.querySelector('.modal header .icon-button').click()");
 await setValue('select[aria-label="فلترة الفئة الرئيسية"]',f.main);
 await setValue('select[aria-label="فلترة الفئة الثانوية"]',f.boards);
 await wait("document.querySelector('select[aria-label=\"فلترة الفئة الفرعية\"]') && document.querySelectorAll('tbody tr').length===2",'secondary filter includes sub-category items');
 console.log('PASS: three category levels (tree, sub-category button, no fourth level), POS main/secondary/sub navigation with general items, catalog images, priced order line');
}finally{socket?.close();child.kill();}
