const {test,expect}=require('@playwright/test');
const path=require('node:path');
test.use({serviceWorkers:'block'});
const now=new Date('2026-12-11T16:30:00Z');
async function boot(page,hours,workDay=null){
 await page.clock.setFixedTime(now);
 await page.route(/https:\/\/telegram\.org\/js\/telegram-web-app\.js/,route=>route.fulfill({contentType:'application/javascript',body:'window.Telegram={WebApp:{initData:"test",initDataUnsafe:{user:{id:123}},platform:"ios",ready(){},expand(){}}};'}));
 await page.route('**/api/**',route=>{
   const walkedAt=new Date(+now-hours*3600000).toISOString();
   const walk={actor:'Рустам',walkedAt,peed:true};
   return route.fulfill({json:{ok:true,actor:'Рустам',home:{activity:{lulu:{lastWalk:walk,walksMonth:[walk]}},workDay},lulu:{lastWalk:walk,walksMonth:[walk]}}});
 });
 await page.route('**/lulu-avatar-535.mp4',route=>route.fulfill({path:path.join(__dirname,'../../public/lulu-avatar-535.mp4'),contentType:'video/mp4'}));
 await page.goto('/');await expect(page.locator('body')).toHaveClass(/auth-ok/);
 const avatar=page.locator('#luluProfileAvatar');
 await avatar.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await expect(page.locator('#luluWalkStatus time')).toHaveCount(1);
 return avatar;
}
test('after a long break, Lulu asks to go out on home and profile without moving the avatar',async({page})=>{
 const avatar=await boot(page,9);
 const bubble=page.locator('.lulu-thought:not([hidden])');
 const before=await avatar.boundingBox();
 await expect(bubble).toHaveText('Хочу гулять!',{timeout:8000});
 const bounds=await bubble.boundingBox();
 expect(bounds.y+bounds.height).toBeLessThan(before.y+1);
 expect(bounds.x).toBeGreaterThanOrEqual(8);
 expect(bounds.height).toBeLessThan(25);
 const after=await avatar.boundingBox();
 for(const key of ['x','y','width','height'])expect(Math.abs(after[key]-before[key])).toBeLessThan(0.1);
 if(process.env.LULU_THOUGHT_SCREENSHOTS){
   await page.screenshot({path:process.env.LULU_THOUGHT_SCREENSHOTS+'/Лулу — главная.png'});
 }
 await avatar.click();
 await expect(page.locator('.lulu-profile-page .lulu-thought:not([hidden])')).toHaveText('Хочу гулять!',{timeout:8000});
 await expect(bubble).toHaveCount(1);
 if(process.env.LULU_THOUGHT_SCREENSHOTS){
   await page.screenshot({path:process.env.LULU_THOUGHT_SCREENSHOTS+'/Лулу — профиль.png'});
 }
 await page.locator('.lulu-profile-back').click();
 await expect(page.locator('.lulu-profile-page .lulu-thought')).toHaveCount(0);
});
test('recently walked Lulu shows a playful phrase and works with reduced motion',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 await boot(page,1);
 const bubble=page.locator('.lulu-thought:not([hidden])');
 await expect(bubble).toHaveText(/Когда будем играть\?|Где моя игрушка\?|Почешешь за ушком\?|Может, обнимемся\?|Поиграем в догонялки\?|Кто тут хорошая девочка\?/, {timeout:8000});
 await expect(page.locator('#luluProfileAvatar video')).not.toHaveAttribute('src',/.+/);
});
test('thought clears a visible time label below the partner avatar',async({page})=>{
 await page.setViewportSize({width:320,height:680});
 await page.emulateMedia({reducedMotion:'reduce'});
 const avatar=await boot(page,9);
 await page.evaluate(()=>{
   const avatar=document.querySelector('#luluProfileAvatar').getBoundingClientRect();
   const label=document.createElement('span');
   label.textContent='16:48';label.className='rudi-partner-fasting-hours';label.id='partnerTimeFixture';
   const wrap=document.querySelector('#homeDianaTile .score-avatar-wrap');
   wrap.append(label);
   label.style.cssText='position:absolute!important;transform:none!important;left:0!important;top:0!important;width:48px!important;height:19px!important';
   const initial=label.getBoundingClientRect();
   label.style.setProperty('left',(avatar.left+1-initial.left)+'px','important');
   label.style.setProperty('top',(avatar.top-29-initial.top)+'px','important');
 });
 const bubble=page.locator('.lulu-thought:not([hidden])');
 await expect(bubble).toBeVisible({timeout:8000});
 const [b,t]=await Promise.all([bubble.boundingBox(),page.locator('#partnerTimeFixture').boundingBox()]);
 expect(b.x>=t.x+t.width||b.x+b.width<=t.x||b.y>=t.y+t.height||b.y+b.height<=t.y).toBe(true);
 expect(await avatar.boundingBox()).not.toBeNull();
 if(process.env.LULU_THOUGHT_SCREENSHOTS)await page.screenshot({path:process.env.LULU_THOUGHT_SCREENSHOTS+'/Лулу — время видно.png'});
});

test('Lulu misses Diana on both screens only while her recorded shift is active',async({page})=>{
 const avatar=await boot(page,1,{date:'2026-12-11',working:true,events:[{startTime:'16:00',endTime:'22:00'}]});
 await expect(page.locator('.lulu-thought:not([hidden])')).toHaveText('Скучаю по хозяйке',{timeout:8000});
 await avatar.click();
 await expect(page.locator('.lulu-profile-page .lulu-thought:not([hidden])')).toHaveText('Скучаю по хозяйке',{timeout:8000});
});
test('Lulu uses her normal playful thoughts outside the working shift',async({page})=>{
 await boot(page,1,{date:'2026-12-11',working:true,events:[{startTime:'09:00',endTime:'17:00'}]});
 const bubble=page.locator('.lulu-thought:not([hidden])');
 await expect(bubble).toBeVisible({timeout:8000});
 await expect(bubble).not.toHaveText('Скучаю по хозяйке');
});
