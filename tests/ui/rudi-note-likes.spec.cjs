const {test,expect}=require('@playwright/test');
const {createHandler}=require('../../api/shared-notes.cjs');
test.use({serviceWorkers:'block',colorScheme:'light'});
test('like, unlike, compact pictures and notification deep link reach the exact shared note',async({page})=>{
 const rows=new Map(),events=[];let actor='Рустам';
 const state={getRecord:async(ns,k)=>rows.has(k)?{value:structuredClone(rows.get(k))}:null,set:async(ns,k,v)=>rows.set(k,structuredClone(v)),setIfAbsent:async(ns,k,v)=>{if(rows.has(k))return false;rows.set(k,v);return true},remove:async(ns,k)=>rows.delete(k)};
 const shared=createHandler({state,authorize:req=>({actor:req.actor}),appendNoteActivity:async event=>events.push({...event,id:'like-'+events.length})});
 const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY1cAAAAASUVORK5CYII=';
 async function api(actor,body){let status=200,json;await shared({method:'POST',actor,body},{setHeader(){},status(n){status=n;return this},json(x){json=x;return x}});return {status,json};}
 await api('Диана',{operation:'save',id:'weekend',title:'Выходные',text:'   ',images:[pixel,pixel]});
 await api('Диана',{operation:'save',id:'other',title:'Другая заметка',text:'Не открывать'});
 await page.route(/https:\/\/telegram\.org\/js\/telegram-web-app\.js/,route=>route.fulfill({contentType:'application/javascript',body:'window.Telegram={WebApp:{initData:"test",initDataUnsafe:{user:{id:123}},platform:"ios",ready(){},expand(){}}};'}));
 await page.route('**/api/**',async route=>{
  const url=new URL(route.request().url()),body=route.request().postDataJSON()||{};
  if(url.searchParams.get('route')==='shared-notes'){
   if(body.operation==='migrate-saved')return route.fulfill({json:{ok:true,migration:{complete:true}}});
   return route.fulfill(await api(actor,body));
  }
  if(url.searchParams.get('rudiAction')==='activity')return route.fulfill({json:{ok:true,actor,items:events.filter(e=>e.visibleTo===actor),version:events.length}});
  return route.fulfill({json:{ok:true,actor}});
 });
 await page.goto('/');await expect(page.locator('body')).toHaveClass(/auth-ok/);
 await page.evaluate(()=>window.RudiNotesCenter.open());
 await page.locator('[data-notes-scope=shared]').click();
 const card=page.locator('[data-note-id=weekend]'),button=card.locator('.notes-card-like');
 await expect(button).toHaveAttribute('aria-pressed','false');
 await expect(card.locator('.notes-home-images img')).toHaveCount(2);
 await expect(card.locator('.notes-read-preview')).toBeHidden();
 const gap=await card.evaluate(el=>el.querySelector('.notes-home-images').getBoundingClientRect().top-el.querySelector('h2').getBoundingClientRect().bottom);
 expect(gap).toBeLessThanOrEqual(15);
 await button.click();await expect(button).toHaveAttribute('aria-pressed','true');
 expect(events).toHaveLength(1);
 await button.click();await expect(button).toHaveAttribute('aria-pressed','false');
 expect(events).toHaveLength(1);
 await button.click();await expect(button).toHaveAttribute('aria-pressed','true');
 if(process.env.RUDI_NOTE_SHOT)await page.screenshot({path:process.env.RUDI_NOTE_SHOT});
 actor='Диана';await page.reload();await expect(page.locator('body')).toHaveAttribute('data-rudi-actor','Диана');
 await page.locator('#homeActivityNotificationsButton').click();
 await page.locator('#homeActivityList .home-activity-row').filter({hasText:'Рустам лайкнул заметку «Выходные»'}).first().click();
 await expect(page.locator('#notesCenterViewTitle')).toHaveText('Выходные');
 await expect(page.locator('#notesCenterViewTitle')).toBeVisible();
 await expect(page.locator('#notesCenterImages img')).toHaveCount(2);
 await expect(page.locator('#notesCenterTitle')).toBeHidden();
});
