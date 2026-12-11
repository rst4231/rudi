const {test,expect}=require('@playwright/test');
test.use({serviceWorkers:'block'});

async function openHome(page){
  await page.route(/https:\/\/telegram\.org\/js\/telegram-web-app\.js/,route=>route.fulfill({
    contentType:'application/javascript',
    body:'window.Telegram={WebApp:{initData:"test",initDataUnsafe:{user:{id:123,first_name:"Рустам"}},platform:"ios",ready(){},expand(){}}};'
  }));
  await page.route('**/api/**',route=>route.fulfill({json:{ok:true,actor:'Рустам'}}));
  await page.clock.setFixedTime(new Date('2026-12-11T18:00:00+03:00'));
  await page.goto('/');
  await expect(page.locator('body')).toHaveClass(/auth-ok/);
  return page.locator('body > #rudiDedMoroz');
}
test('Ded Moroz immediately has a fixed visible lane on Home, through Jan 7 only',async({page})=>{
  const lane=await openHome(page);
  await expect(lane).toBeVisible();
  await expect(lane).toBeInViewport({ratio:1});
  await expect(lane).toHaveCSS('pointer-events','none');
  await expect(lane).toHaveCSS('position','fixed');
  await expect(lane).toHaveCSS('z-index','60');
  const hats=await page.locator('#homeRustamTile .score-avatar-wrap, #homeDianaTile .score-avatar-wrap').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el,'::after').backgroundImage));
  expect(hats).toEqual(['none','none']);
  const layout=await lane.evaluate(node=>{
    const card=document.getElementById("homeDashboard");
    const before=card.getBoundingClientRect().height;
    node.hidden=true;
    const without=card.getBoundingClientRect().height;
    node.hidden=false;
    const track=node.getBoundingClientRect();
    const cardRect=card.getBoundingClientRect();
    const overlaps=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
    const controls=[...card.querySelectorAll('button, a, .home-dashboard-astro')].filter(el=>el.getClientRects().length);
    return {before,without,inside:track.right<=cardRect.right&&track.bottom<=cardRect.bottom+1,
            coversControl:controls.some(el=>overlaps(track,el.getBoundingClientRect()))};
  });
  expect(layout.before).toBe(layout.without);
  expect(layout.inside).toBe(true);
  expect(layout.coversControl).toBe(false);

  const runner=lane.locator('.rudi-santa-runner');
  await expect(runner).toHaveCSS('animation-name','rudiSantaRun');
  const x = await runner.evaluate(el=>el.getBoundingClientRect().x);
  await expect.poll(()=>runner.evaluate(el=>el.getBoundingClientRect().x)).toBeGreaterThan(x+20);
  if(process.env.RUDI_SANTA_SCREENSHOT){
    await lane.scrollIntoViewIfNeeded();
    await page.screenshot({path:process.env.RUDI_SANTA_SCREENSHOT});
  }
  for(const [stamp,visible] of [['2027-01-07T23:59:59+03:00',true],['2027-01-08T00:00:00+03:00',false]]){
    await page.clock.setFixedTime(new Date(stamp));
    await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
    if(visible) await expect(lane).toBeVisible();
    else await expect(lane).toBeHidden();
  }
  await expect(page.locator('#rudiWinterGarland')).toBeVisible();
  await page.clock.setFixedTime(new Date('2027-01-07T12:00:00+03:00'));
  await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
  await page.evaluate(()=>window.RUDI_NAVIGATE_TO_TAB('schedule'));
  await expect(lane).toBeHidden();
});
test('reduced motion keeps the same guest visible without movement',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  const lane=await openHome(page);
  await expect(lane).toBeVisible();
  await expect(lane.locator('.rudi-santa-runner')).toHaveCSS('animation-name','none');
});

test('foreground remains inside the compact card on a narrow phone',async({page})=>{
  await page.setViewportSize({width:320,height:680});
  const lane=await openHome(page);
  await expect(lane).toBeVisible();
  await expect.poll(()=>lane.evaluate(el=>el.getBoundingClientRect().width)).toBeGreaterThan(100);
  if(process.env.RUDI_SANTA_NARROW_SCREENSHOT){
    await lane.evaluate(el=>{
      for(const animation of el.getAnimations({subtree:true})){
        animation.pause();
        animation.currentTime=3960;
      }
    });
    await page.screenshot({path:process.env.RUDI_SANTA_NARROW_SCREENSHOT});
  }
});
test('each completed run moves Santa to another visible card',async({page})=>{
  const lane=await openHome(page);
  await expect(lane).toHaveAttribute('data-santa-route','homeDashboard');
  const runner=lane.locator('.rudi-santa-runner');
  const original=await lane.boundingBox();
  await runner.evaluate(node=>node.dispatchEvent(new AnimationEvent('animationiteration',{bubbles:true,animationName:'rudiSantaRun'})));
  await expect(lane).toHaveAttribute('data-santa-route','homeRustamTile');
  const next=await lane.boundingBox();
  expect(next.y).toBeGreaterThan(original.y+40);
  await page.locator('#homeDianaTile').scrollIntoViewIfNeeded();
  await runner.evaluate(node=>node.dispatchEvent(new AnimationEvent('animationiteration',{bubbles:true,animationName:'rudiSantaRun'})));
  await expect(lane).not.toHaveAttribute('data-santa-route','homeRustamTile');
});
