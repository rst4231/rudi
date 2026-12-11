const {test,expect}=require('@playwright/test');
test.use({serviceWorkers:'block'});
test('rain and snow are visible on Home only, including when notes overlay Home',async({page})=>{
 await page.route(/https:\/\/telegram\.org\/js\/telegram-web-app\.js/,route=>route.fulfill({contentType:'application/javascript',body:'window.Telegram={WebApp:{initData:"test",initDataUnsafe:{user:{id:123}},platform:"ios",ready(){},expand(){}}};'}));
 await page.route('**/api/**',route=>route.fulfill({json:{ok:true,actor:'Рустам'}}));
 await page.goto('/');await expect(page.locator('body')).toHaveClass(/auth-ok/);
 async function weather(code){await page.evaluate(code=>{
  window.RUDI_WEATHER.get=async()=>({fetchedAt:Date.now(),location:{resolved:true},current:{weather_code:code}});
  window.RUDI_EFFECTS.init({actor:'Рустам',birthdays:[]});
 },code);}
 const snow=page.locator('#rudi-effect-snow'),rain=page.locator('#rudi-effect-rain');
 await weather(71);await expect(snow).toBeVisible();
 await page.evaluate(()=>window.RudiNotesCenter.open());await expect(page.locator('body')).toHaveClass(/notes-center-open/);await expect(snow).toBeHidden();
 await page.evaluate(()=>window.RudiNotesCenter.close());await expect(snow).toBeVisible();
 await page.evaluate(()=>window.RUDI_NAVIGATE_TO_TAB('schedule'));await expect(snow).toBeHidden();
 await weather(61);await expect(rain).toBeHidden();
 await page.evaluate(()=>window.RUDI_NAVIGATE_TO_TAB('home'));await expect(rain).toBeVisible();
});
