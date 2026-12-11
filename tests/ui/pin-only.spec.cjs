const {test,expect,devices}=require('@playwright/test');
test.use({userAgent:devices['iPhone 13'].userAgent,serviceWorkers:'block'});

test('one keypad accepts a verified PIN, keeps the interval and reuses the form offline',async({page})=>{
  const actor='Рустам',pin='123456';
  let online=true,session=false,serverAttempts=0;
  await page.addInitScript(actor=>{
    localStorage.setItem('rudi:iphone:faceid-interval:v2:'+actor,'10m');
  },actor);
  await page.route('**/api/**',async route=>{
    const action=new URL(route.request().url()).searchParams.get('rudiAction');
    if(action==='app-auth'){
      if(!online)return route.abort('internetdisconnected');
      return route.fulfill({status:session?200:401,json:session?{ok:true,actor}:{ok:false,error:'rudi-session-required'}});
    }
    if(action==='browser-auth'){
      if(!online)return route.abort('internetdisconnected');
      const body=route.request().postDataJSON();
      serverAttempts++;
      if(body.actor!==actor||body.pin!==pin)return route.fulfill({status:401,json:{ok:false,error:'rudi-pin-invalid'}});
      session=true;
      return route.fulfill({json:{ok:true,actor}});
    }
    if(action==='passkey')throw new Error('PIN flow unexpectedly called WebAuthn');
    if(!online)return route.abort('internetdisconnected');
    return route.fulfill({json:{ok:true}});
  });
  const title=page.locator('#appGateTitle');
  const gate=page.locator('#appGate');
  const keypad=gate.getByRole('group',{name:'Цифровая клавиатура'});
  const input=gate.getByLabel('PIN-код из 6 цифр');
  const signIn=gate.getByRole('button',{name:'Войти',exact:true});
  async function enter(digits){
    for(const digit of digits)await keypad.getByRole('button',{name:digit,exact:true}).tap();
  }
  await page.goto('/');
  await expect(title).toHaveText('Вход по PIN');
  await gate.getByRole('button',{name:actor,exact:true}).tap();
  await expect(input).toHaveAttribute('inputmode','none');
  const identity=gate.locator('#rudiPinIdentity');
  const portrait=identity.locator('.rudi-pin-avatar');
  await expect(identity.locator('strong')).toHaveText(actor);
  await expect(portrait).toHaveText('Р');
  expect((await identity.boundingBox()).y).toBeLessThan((await title.boundingBox()).y);

  for (const key of await keypad.getByRole('button').all()) {
    const box = await key.boundingBox();
    expect(box).not.toBeNull();
    expect(box.height).toBeGreaterThanOrEqual(60);
    expect(Math.abs(box.width - box.height)).toBeLessThan(1);
    expect(await key.evaluate(e=>getComputedStyle(e).borderTopLeftRadius)).toBe('50%');
  }
  expect(await keypad.getByRole('button',{name:'1',exact:true}).evaluate(e=>parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(25);

  await enter('19');
  await keypad.getByRole('button',{name:'Удалить последнюю цифру'}).tap();
  await expect(input).toHaveValue('1');
  await enter('23450');
  await signIn.tap();
  await expect(gate.getByText('Неверный PIN.')).toBeVisible();
  await enter(pin);
  await signIn.tap();
  await expect(page.locator('body')).toHaveClass(/auth-ok/);
  expect(serverAttempts).toBe(2);

  await page.reload();
  await expect(page.locator('body')).toHaveClass(/auth-ok/);
  expect(serverAttempts).toBe(2);
  await page.evaluate(actor=>{
    const key='rudi:iphone:pin-grant:v1:'+actor, grant=JSON.parse(localStorage.getItem(key));
    grant.confirmedAt=Date.now()-600001;
    grant.expiresAt=grant.confirmedAt+600000;
    localStorage.setItem(key,JSON.stringify(grant));
    localStorage.setItem('rudi-profile-cache-v1',JSON.stringify({actor,selfProfile:{
      photoDataUrl:'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
    }}));
  },actor);
  online=false;
  await page.reload();
  await expect(title).toHaveText('Вход по PIN');
  await expect(identity.locator('strong')).toHaveText(actor);
  await expect(portrait).toBeVisible();
  await expect(portrait.locator('img')).toBeVisible();
  expect((await identity.boundingBox()).y).toBeLessThan((await title.boundingBox()).y);
  if(process.env.RUDI_PIN_SCREENSHOT)await page.screenshot({path:process.env.RUDI_PIN_SCREENSHOT});
  await enter('023456');
  await signIn.tap();
  await expect(gate.getByText('Неверный PIN.')).toBeVisible();
  await enter(pin);
  await signIn.tap();
  await expect(page.locator('body')).toHaveClass(/auth-ok/);
  await expect(page.locator('body')).toHaveAttribute('data-offline-mode','1');
  expect(serverAttempts).toBe(2);
});
