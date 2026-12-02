const {test,expect}=require('@playwright/test');

test('shared calendar popup stays usable during a personal calendar outage',async({page})=>{
 await page.route('**/partner-recovery-fixture',route=>route.fulfill({
  contentType:'text/html',
  body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><body data-app-tab="home"><section id="tile"><div class="profile-person-head"><div class="identity"><span class="partner-header-avatar">Фото</span><div class="person"><span id="partnerHeaderName">Диана</span></div></div></div><div class="profile-person-details"></div></section><link rel="stylesheet" href="/partner-profile.css"><script src="/partner-profile.js"></script>'
 }));
 await page.route('**/api/**',route=>route.fulfill({json:{ok:true}}));
 await page.goto('/partner-recovery-fixture');
 await page.evaluate(()=>{
  RudiPartnerProfile.bind(document.querySelector('#tile'),'Диана',{
   balance:()=>0,loadWishes:async()=>[],openStars:()=>{},
   loadTaskCounts:async()=>({ok:true,partner:'Диана',available:false,total:null,counts:null,
    sharedTasks:[{title:'Совместная прогулка',time:'09:00',periods:['morning']}],
    tomorrow:{available:false,total:null,counts:null,sharedTasks:[]}})
  });
 });
 await page.getByText('Фото',{exact:true}).click();
 await expect(page.getByText('Часть календаря недоступна')).toBeVisible();
 await page.locator('[data-task-day="today"] [data-period="morning"]').click();
 const popup=page.locator('.partner-shared-task-dialog');
 await expect(popup).toBeVisible();
 await expect(popup.locator('h3')).toHaveText('Сегодня · Совместные дела утром');
 await expect(popup).toContainText('Совместная прогулка');
 await expect(popup).toContainText('Здесь только совместные');
 await popup.getByRole('button',{name:'Закрыть'}).click();
 await expect(popup).toBeHidden();
 await page.locator('.partner-profile-back').click();
 await expect(page.locator('.partner-profile-page')).toHaveCount(0);
});
