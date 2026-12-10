'use strict';
const fs=require('node:fs');
const {test,expect}=require('@playwright/test');
test.use({userAgent:'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36',serviceWorkers:'block'});
const actor='Рустам';
const recipe={title:'Курица с рисом',summary:'Несложный обед',timeMinutes:15,difficulty:'Легко',
 ingredients:[{name:'Рис',amount:'200 г'}],steps:['Промойте рис','Сварите рис','Добавьте курицу'],
 imageKey:'1'.repeat(64),imageTicket:'signed-ticket-for-test'};
for(const unavailable of [false,true])test('recipe stays usable when illustration '+(unavailable?'is unavailable':'appears and is reused'),async({page})=>{
 let calls=0,release;
 const finished=new Promise(resolve=>{release=resolve;});
 const jpg=fs.readFileSync('public/icon-192-v176.jpg');
 await page.route('**/api/**',async route=>{
  const action=new URL(route.request().url()).searchParams.get('rudiAction');
  if(action==='app-auth')return route.fulfill({json:{ok:true,actor}});
  if(action==='recipes'){
   const body=route.request().postDataJSON();
   return route.fulfill({json:body.operation==='detail'?{ok:true,recipe}:{ok:true,recipes:[{id:'one',title:recipe.title,summary:recipe.summary}]}});
  }
  if(action==='recipe-photo'){
   calls++;
   const body=route.request().postDataJSON();
   expect(body.key).toBe(recipe.imageKey);expect(body.ticket).toBe(recipe.imageTicket);
   await finished;
   return unavailable?route.fulfill({status:204}):route.fulfill({contentType:'image/jpeg',body:jpg});
  }
  return route.fulfill({json:{ok:true}});
 });
 await page.goto('/?tab=products');
 await expect(page.locator('body')).toHaveClass(/auth-ok/);
 await page.locator('[data-kitchen-view=recipes]').click();
 await page.locator('#recipeIngredients').fill('рис, курица');
 await page.locator('#recipeGenerate').click();
 const first=page.locator('#recipeSuggestions button').first();
 await first.click();
 const detail=page.locator('#recipeDetails');
 await expect(detail.getByRole('heading',{name:recipe.title})).toBeVisible();
 await expect(detail.getByRole('button',{name:'Готовить'})).toBeVisible();
 await expect(detail.getByText('Готовлю иллюстрацию…')).toBeVisible();
 release();
 if(unavailable){
  await expect(detail.getByText('Иллюстрация пока недоступна')).toBeVisible();
  await expect(detail.getByText('Сварите рис')).toBeVisible();
 }else{
  const photo=detail.getByRole('img',{name:'Иллюстрация к блюду: '+recipe.title});
  await expect(photo).toBeVisible();
  expect(await photo.evaluate(node=>node.complete&&node.naturalWidth>0)).toBe(true);
  await first.click();
  await expect(photo).toBeVisible();
  expect(calls).toBe(1);
 }
});
