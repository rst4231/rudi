const path=require('node:path');
const {test,expect}=require('@playwright/test');
test.use({serviceWorkers:'block'});
async function launch(page){
 await page.route(/https:\/\/telegram\.org\/js\/telegram-web-app\.js/,route=>route.fulfill({contentType:'application/javascript',body:'window.Telegram={WebApp:{initData:"test",initDataUnsafe:{user:{id:123}},platform:"ios",ready(){},expand(){}}};'}));
 await page.route('**/api/**',route=>route.fulfill({json:{ok:true,actor:'Рустам'}}));
 await page.route('**/lulu-avatar-535.mp4',route=>route.fulfill({path:path.join(__dirname,'../../public/lulu-avatar-535.mp4'),contentType:'video/mp4'}));
 await page.goto('/');await expect(page.locator('body')).toHaveClass(/auth-ok/);
}
test('same silent inline Lulu clip plays on the home avatar and in the profile corner',async({page})=>{
 await launch(page);
 const button=page.locator('#luluProfileAvatar'),home=button.locator('video');
 await button.scrollIntoViewIfNeeded();
 await expect(home).toHaveAttribute('src','/lulu-avatar-535.mp4');
 await expect.poll(()=>home.evaluate(v=>!v.paused&&v.currentTime>0&&v.muted&&v.playsInline)).toBe(true);
 const card=await button.boundingBox();
 expect(card.width).toBeLessThan(65);
 await button.click();
 const profile=page.locator('.lulu-profile-page .lulu-profile-avatar video');
 await expect(profile).toHaveAttribute('src','/lulu-avatar-535.mp4');
 await expect.poll(()=>profile.evaluate(v=>!v.paused&&v.currentTime>0&&v.muted&&v.playsInline)).toBe(true);
 await expect.poll(()=>home.evaluate(v=>v.paused)).toBe(true);
 await page.locator('.lulu-profile-back').click();
 await expect(profile).toHaveCount(0);
});
test('reduced motion keeps the original photo and never starts downloading the clip',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});await launch(page);
 const button=page.locator('#luluProfileAvatar'),home=button.locator('video');
 await button.scrollIntoViewIfNeeded();
 await expect(button.locator('img')).toBeVisible();
 await expect(home).not.toHaveAttribute('src',/.+/);
 await button.click();
 const link=page.locator('.lulu-profile-page .lulu-profile-avatar');
 await expect(link.locator('img')).toBeVisible();
 await expect(link.locator('video')).not.toHaveAttribute('src',/.+/);
});
test('Lulu loops in both places without enlarging the profile avatar',async({page})=>{
 await launch(page);
 const button=page.locator('#luluProfileAvatar'),home=button.locator('video');
 async function checkLoop(video){
   await expect.poll(()=>video.evaluate(v=>!v.paused&&v.readyState>=2)).toBe(true);
   await expect(video).toHaveJSProperty('loop',true);
   await video.evaluate(v=>{v.currentTime=v.duration-.22;});
   await expect.poll(()=>video.evaluate(v=>!v.paused&&v.currentTime>0&&v.currentTime<1)).toBe(true);
 }
 await button.scrollIntoViewIfNeeded();
 await checkLoop(home);
 await button.click();
 const host=page.locator('.lulu-profile-page .lulu-profile-avatar');
 const profile=host.locator('video');
 await checkLoop(profile);
 const geometry=await host.evaluate(h=>{
   const img=h.querySelector('img'),video=h.querySelector('video'),frame=video.parentElement;
   const box=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height];};
   const b=parseFloat(getComputedStyle(h).borderLeftWidth)||0;
   const r=box(h);
   return {host:r.slice(2),photo:box(img),frame:box(frame),video:box(video),inner:[r[0]+b,r[1]+b,r[2]-2*b,r[3]-2*b]};
 });
 expect(geometry.host).toEqual([60,60]);
 expect(geometry.photo).toEqual(geometry.inner);
 expect(geometry.frame).toEqual(geometry.inner);
 expect(geometry.video[2]/geometry.frame[2]).toBeCloseTo(512/432,3);
 await expect.poll(()=>home.evaluate(v=>v.paused)).toBe(true);
 await page.locator('.lulu-profile-back').click();
 await button.scrollIntoViewIfNeeded();
 await expect.poll(()=>home.evaluate(v=>!v.paused)).toBe(true);
});
