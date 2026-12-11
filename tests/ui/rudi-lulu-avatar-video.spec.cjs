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
