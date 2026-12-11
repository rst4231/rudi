const {test,expect,devices}=require('@playwright/test');
test.use({userAgent:devices['iPhone 13'].userAgent,serviceWorkers:'block'});

test('one keypad accepts a verified PIN, keeps the interval and reuses the form offline',async({page,browserName})=>{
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
  async function enter(digits){
    for(const digit of digits)await keypad.getByRole('button',{name:digit,exact:true}).tap();
  }
  await page.setViewportSize({width:375,height:667});
  const card=gate.locator('.app-gate-card');
  async function expectOneScreen(){
    const layout=await gate.evaluate(element=>{
      const bounds=element.getBoundingClientRect();
      const bottom=element.querySelector('.rudi-auth-status').getBoundingClientRect().bottom;
      const avatar=element.querySelector('.rudi-pin-avatar').getBoundingClientRect();
      const banner=document.querySelector('.rudi-offline-banner:not([hidden])')?.getBoundingClientRect();
      return {gateTop:bounds.top,gateBottom:bounds.bottom,formBottom:bottom,
        avatarTop:avatar.top,bannerBottom:banner?.bottom??0,
        viewportHeight:window.visualViewport.height,scrollHeight:element.scrollHeight,
        clientHeight:element.clientHeight};
    });
    expect(layout.gateTop).toBeGreaterThanOrEqual(0);
    expect(layout.gateBottom).toBeLessThanOrEqual(layout.viewportHeight+1);
    expect(layout.formBottom).toBeLessThanOrEqual(layout.viewportHeight-6);
    expect(layout.avatarTop).toBeGreaterThanOrEqual(layout.bannerBottom);
    expect(layout.scrollHeight).toBeLessThanOrEqual(layout.clientHeight+1);
    await expect(card).toHaveCSS('border-top-width','0px');
    await expect(gate).toHaveCSS('overflow-y','clip');
    const touch=await gate.evaluate(element=>{
      const key=element.querySelector('.rudi-pin-keypad button');
      // WebKit does not expose a constructor for Touch; use a cancellable
      // DOM event to verify the app's single-finger handler in both engines.
      const move=new Event('touchmove',{bubbles:true,cancelable:true});
      Object.defineProperty(move,'touches',{value:[{identifier:1,target:key,clientX:40,clientY:180}]});
      key.dispatchEvent(move);
      return move.defaultPrevented;
    });
    expect(touch).toBe(true);

    await expect(gate).toHaveCSS('overscroll-behavior-y','none');
    await expect(page.locator('html')).toHaveCSS('overflow-y','hidden');
    const before=await page.evaluate(()=>[window.scrollY,document.getElementById('appGate').scrollTop]);
    if(browserName!=='webkit'){
      await page.mouse.move(160,280);
      await page.mouse.wheel(0,600);
    }
    expect(await page.evaluate(()=>[window.scrollY,document.getElementById('appGate').scrollTop])).toEqual(before);

    await expect(gate.getByRole('button',{name:'Войти',exact:true})).toHaveCount(0);
  }
  await page.goto('/');
  await expect(title).toHaveText('Вход по PIN');
  await gate.getByRole('button',{name:actor,exact:true}).tap();
  await expect(input).toHaveAttribute('inputmode','none');
  await expect(input).toBeFocused();
  await expect(input).toHaveCSS('box-shadow','none');
  await expect(input).toHaveCSS('outline-style','none');
  await expect(input).toHaveCSS('border-top-width','0px');
  await expectOneScreen();
  const identity=gate.locator('#rudiPinIdentity');
  const portrait=identity.locator('.rudi-pin-avatar');
  await expect(identity.locator('strong')).toHaveText(actor);
  await expect(portrait).toHaveText('Р');
  expect((await identity.boundingBox()).y).toBeLessThan((await title.boundingBox()).y);

  for (const key of await keypad.getByRole('button').all()) {
    const box = await key.boundingBox();
    expect(box).not.toBeNull();
    expect(box.height).toBeGreaterThanOrEqual(74);
    expect(Math.abs(box.width - box.height)).toBeLessThan(1);
    expect(await key.evaluate(e=>getComputedStyle(e).borderTopLeftRadius)).toBe('50%');
  }
  expect(await keypad.getByRole('button',{name:'1',exact:true}).evaluate(e=>parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(25);

  if(process.env.RUDI_PIN_FIRST_SCREENSHOT)await page.screenshot({path:process.env.RUDI_PIN_FIRST_SCREENSHOT});
  await enter('19');
  await keypad.getByRole('button',{name:'Удалить последнюю цифру'}).tap();
  await expect(input).toHaveValue('1');
  await enter('2345');
  expect(serverAttempts).toBe(0);
  await enter('0');
  await expect(gate.getByText('Неверный PIN-код',{exact:true})).toBeVisible();
  if(process.env.RUDI_PIN_ERROR_SCREENSHOT)await page.screenshot({path:process.env.RUDI_PIN_ERROR_SCREENSHOT});
  await enter(pin);
  await expect(page.locator('body')).toHaveClass(/auth-ok/);
  await expect(page.locator('body')).not.toHaveClass(/auth-pin-locked/);
  expect(serverAttempts).toBe(2);

  await page.reload();
  await expect(page.locator('body')).toHaveClass(/auth-ok/);
  await expect(page.locator('body')).not.toHaveClass(/auth-pin-locked/);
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
  await page.setViewportSize({width:320,height:568});
  await expectOneScreen();
  if(process.env.RUDI_PIN_SCREENSHOT)await page.screenshot({path:process.env.RUDI_PIN_SCREENSHOT});
  await enter('023456');
  await expect(gate.getByText('Неверный PIN-код',{exact:true})).toBeVisible();
  await enter(pin);
  await expect(page.locator('body')).toHaveClass(/auth-ok/);
  await expect(page.locator('body')).not.toHaveClass(/auth-pin-locked/);
  await expect(page.locator('body')).toHaveAttribute('data-offline-mode','1');
  expect(serverAttempts).toBe(2);
});
