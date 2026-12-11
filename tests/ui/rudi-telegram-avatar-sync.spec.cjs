const {test,expect}=require('@playwright/test');
const graphic=c=>'data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><rect width="12" height="12" fill="'+c+'"/></svg>').toString('base64');
test.use({serviceWorkers:'block'});
test('Telegram photo changes on both cards, while unchanged photos keep their source',async({page})=>{
 await page.clock.install({time:new Date('2026-12-11T18:00:00Z')});
 const oldSelf=graphic('red'),oldPartner=graphic('blue'),newPartner=graphic('green');
 await page.route(/https:\/\/telegram\.org\/js\/telegram-web-app\.js/,route=>route.fulfill({contentType:'application/javascript',body:'window.Telegram={WebApp:{initData:"test",initDataUnsafe:{user:{id:123}},platform:"ios",ready(){},expand(){}}};'}));
 let refresh=0,lastKeys;
 await page.route('**/api/**',route=>{
  const action=new URL(route.request().url()).searchParams.get('rudiAction');
  const data={ok:true,actor:'Рустам'};
  if(action==='app-bootstrap'){
   data.selfProfile={name:'Рустам',photoKey:'R1',photoDataUrl:oldSelf};
   data.partnerProfile={name:'Диана',photoKey:'D1',photoDataUrl:oldPartner};
  }
  if(action==='telegram-profiles'){
   refresh++;
   lastKeys=route.request().postDataJSON().knownProfilePhotos;
   data.selfProfile={name:'Рустам',photoKey:'R1',photoUnchanged:true};
   data.partnerProfile={name:'Диана',photoKey:'D2',photoDataUrl:newPartner};
  }
  return route.fulfill({json:data});
 });
 await page.goto('/');
 const self=page.locator('#avatarImage'),partner=page.locator('#partnerProfileImage');
 await expect(self).toHaveAttribute('src',oldSelf);await expect(partner).toHaveAttribute('src',oldPartner);
 await page.evaluate(()=>{window.avatarWrites=0;new MutationObserver(records=>{window.avatarWrites+=records.length}).observe(document.querySelector('#avatarImage'),{attributes:true,attributeFilter:['src']});});
 await page.clock.fastForward(11*60000);
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await expect(partner).toHaveAttribute('src',oldPartner);
 expect(refresh).toBe(0);
 await page.clock.fastForward(30*24*60*60000);
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await expect(partner).toHaveAttribute('src',newPartner);
 await expect(self).toHaveAttribute('src',oldSelf);
 expect(await page.evaluate(()=>window.avatarWrites)).toBe(0);
 expect(lastKeys).toEqual({self:'R1',partner:'D1'});expect(refresh).toBe(1);
});
