const {test,expect}=require('@playwright/test');
test.use({serviceWorkers:'block'});
for(const actor of ['Рустам','Диана'])test('shows the same Moscow-day sequence on Home for '+actor,async({page})=>{
  await page.route(/https:\/\/telegram\.org\/js\/telegram-web-app\.js/,route=>route.fulfill({
    contentType:'application/javascript',
    body:'window.Telegram={WebApp:{initData:"test",initDataUnsafe:{user:{id:123,first_name:'+JSON.stringify(actor)+'}},platform:"ios",ready(){},expand(){}}};'
  }));
  await page.route('**/api/**',route=>route.fulfill({json:{ok:true,actor}}));
  await page.clock.setFixedTime(new Date('2026-12-11T23:59:59+03:00'));
  await page.goto('/');
  const line=page.locator('#homeDashboard #compliment');
  await expect(line).toBeVisible();
  await expect(line).toHaveText('С тобой даже обычный день становится теплее.');
  await page.reload();
  await expect(line).toHaveText('С тобой даже обычный день становится теплее.');
  await page.clock.setFixedTime(new Date('2026-12-12T00:00:00+03:00'));
  await page.reload();
  await expect(line).toBeVisible();
  await expect(line).not.toHaveText('С тобой даже обычный день становится теплее.');
  await page.evaluate(()=>window.RUDI_NAVIGATE_TO_TAB('schedule'));
  await expect(line).toBeHidden();
});
