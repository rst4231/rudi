const {test,expect}=require('@playwright/test');

test.use({serviceWorkers:'block'});

test('winter garland is visible in the first authenticated mobile Home viewport',async({page})=>{
  const actor='Рустам';
  await page.route(/https:\/\/telegram\.org\/js\/telegram-web-app\.js/,route=>route.fulfill({
    contentType:'application/javascript',
    body:'window.Telegram={WebApp:{initData:"test",initDataUnsafe:{user:{id:123,first_name:"Рустам"}},platform:"ios",ready(){},expand(){}}};'
  }));
  await page.route('**/api/**',route=>route.fulfill({json:{ok:true,actor}}));
  await page.clock.setFixedTime(new Date('2026-12-11T08:00:00+03:00'));
  await page.goto('/');
  const home=page.locator('#homeDashboard');
  await expect(page.locator('body')).toHaveClass(/auth-ok/);
  await expect(home).toBeVisible();

  const garland=home.locator('#rudiWinterGarland');
  await expect(garland).toBeVisible();
  await expect(garland).toBeInViewport({ratio:1});
  await expect(page.locator('body')).toHaveAttribute('data-rudi-new-year','1');
  if(process.env.RUDI_WINTER_SCREENSHOT)await page.screenshot({path:process.env.RUDI_WINTER_SCREENSHOT});

  await page.locator('#dailyQuestionTile').evaluate(node=>node.hidden=true);
  await expect(page.locator('#rudiWinterTree')).toBeVisible();

  for(const [stamp,visible] of [
    ['2026-12-10T23:59:59+03:00',false],
    ['2027-01-11T23:59:59+03:00',true],
    ['2027-01-12T00:00:00+03:00',false]
  ]){
    await page.clock.setFixedTime(new Date(stamp));
    await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
    if(visible) await expect(garland).toBeVisible();
    else await expect(garland).toBeHidden();
    if(visible) await expect(page.locator('body')).toHaveAttribute('data-rudi-new-year','1');
    else await expect(page.locator('body')).not.toHaveAttribute('data-rudi-new-year','1');
  }
  await page.clock.setFixedTime(new Date('2027-01-11T12:00:00+03:00'));
  await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
  await page.evaluate(()=>window.RUDI_NAVIGATE_TO_TAB('schedule'));
  await expect(page.locator('body')).toHaveAttribute('data-app-tab','schedule');
  await expect(garland).toBeHidden();
});
