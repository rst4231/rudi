const {test,expect}=require('@playwright/test');
const path=require('node:path');
test.use({serviceWorkers:'block'});
const now=new Date('2026-12-11T16:30:00Z');
async function boot(page,hours){
 await page.clock.setFixedTime(now);
 await page.route(/https:\/\/telegram\.org\/js\/telegram-web-app\.js/,route=>route.fulfill({contentType:'application/javascript',body:'window.Telegram={WebApp:{initData:"test",initDataUnsafe:{user:{id:123}},platform:"ios",ready(){},expand(){}}};'}));
 await page.route('**/api/**',route=>{
   const walkedAt=new Date(+now-hours*3600000).toISOString();
   const walk={actor:'Рустам',walkedAt,peed:true};
   return route.fulfill({json:{ok:true,actor:'Рустам',home:{activity:{lulu:{lastWalk:walk,walksMonth:[walk]}}},lulu:{lastWalk:walk,walksMonth:[walk]}}});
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
 expect(await avatar.boundingBox()).toEqual(before);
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
