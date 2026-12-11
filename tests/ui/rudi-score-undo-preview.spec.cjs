const {test,expect}=require('@playwright/test');
const {awardScore,reverseOwnTodayScore,scoreView,readScoreState}=require('../../api/score-store.cjs');
test.use({serviceWorkers:'block'});
test('stars history offers undo only for own today credit and applies exact reversal',async({page})=>{
 const now=Date.parse('2026-12-11T19:04:00+03:00');
 const opt={now,scoreCache:{async get(){return this.value},async set(k,v){this.value=v}}};
 await awardScore('Рустам',10,{dedupeKey:'today',detail:'Вынести мусор'},opt);
 await awardScore('Рустам',10,{dedupeKey:'yesterday',detail:'Вчерашнее дело',occurredAt:'2026-12-10T18:00:00+03:00'},opt);
 const received=[];
 await page.route(/https:\/\/telegram\.org\/js\/telegram-web-app\.js/,route=>route.fulfill({contentType:'application/javascript',body:'window.Telegram={WebApp:{initData:"test",initDataUnsafe:{user:{id:123}},platform:"ios",ready(){},expand(){}}};'}));
 await page.route('**/api/**',async route=>{
  const url=new URL(route.request().url()),body=route.request().postDataJSON()||{};
  if(url.searchParams.get('rudiAction')==='score'){
   if(body.operation==='undo-earn'){received.push(body.historyId);await reverseOwnTodayScore('Рустам',body.historyId,opt);}
   return route.fulfill({json:{ok:true,actor:'Рустам',score:scoreView(await readScoreState(opt),opt)}});
  }
  return route.fulfill({json:{ok:true,actor:'Рустам'}});
 });
 await page.clock.setFixedTime(new Date(now));await page.goto('/');await expect(page.locator('body')).toHaveClass(/auth-ok/);
 await page.evaluate(()=>window.RudiStars.openHistory());
 const undo=page.getByRole('button',{name:'Отменить начисление: Вынести мусор'});
 await expect(undo).toBeVisible();
 const alignment=await undo.evaluate(button=>{
  const row=button.closest('.score-history-row');
  const points=row.querySelector('b').getBoundingClientRect();
  const control=button.getBoundingClientRect();
  return {rightSide:control.left>=points.right, center:Math.abs((control.top+control.bottom-points.top-points.bottom)/2),width:control.width};
 });
 expect(alignment.rightSide).toBe(true);
 expect(alignment.center).toBeLessThan(3);
 expect(alignment.width).toBeLessThan(75);
 if(process.env.RUDI_UNDO_SHOT)await page.screenshot({path:process.env.RUDI_UNDO_SHOT});

 await expect(page.locator('.score-history-undo')).toHaveCount(1);
 await undo.click();
 await expect(page.locator('.score-history-undo')).toHaveCount(0);
 await expect(page.getByText('Начисление отменено',{exact:false})).toBeVisible();
 expect(received).toHaveLength(1);
 expect(scoreView(await readScoreState(opt),opt).balances['Рустам']).toBe(1);
});
