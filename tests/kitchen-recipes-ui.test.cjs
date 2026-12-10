const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.css'), 'utf8');
const pwa = fs.readFileSync(path.join(__dirname, '..', 'public', 'pwa-extras.js'), 'utf8');
const pwaCss = fs.readFileSync(path.join(__dirname, '..', 'public', 'pwa-extras.css'), 'utf8');

test('Kitchen tab exposes separate Products and recipe blocks', () => {
  assert.match(html, /id="kitchenTitle">Кухня</);
  assert.match(html, /id="productsListCard"/);
  assert.match(html, /id="recipeIdeasCard"/);
  assert.match(html, />Что можно приготовить</);
  assert.match(html, /data-app-tab="products"[\s\S]*?<span>Кухня<\/span>/);
});

test('recipe generator has manual ingredients and all requested selectors', () => {
  assert.match(html, /id="recipeIngredients"/);
  for (const value of ['oven','stove','multicooker']) assert.match(html, new RegExp('data-recipe-equipment="' + value + '"'));
  for (const value of ['breakfast','lunch','snack','dinner']) assert.match(html, new RegExp('data-recipe-meal="' + value + '"'));
  for (const value of ['russian','italian','mexican','georgian']) assert.match(html, new RegExp('data-recipe-cuisine="' + value + '"'));
  for (const value of ['5','10','15','30','45']) assert.match(html, new RegExp('data-recipe-time="' + value + '"'));
  assert.match(js, /timeMinutes:Number\(recipeChoiceValue\('data-recipe-time'\)\|\|15\)/);
  assert.match(html, /id="recipeGenerate"/);
});

test('breakfast and snack expose sweet and savory taste filters', () => {
  assert.match(html, /id="recipeTasteGroup"[^>]*hidden/);
  assert.match(html, /id="recipeTasteChoices"/);
  assert.match(js, /RECIPE_TASTES_BY_MEAL=\{[\s\S]*?breakfast:[\s\S]*?sweet[\s\S]*?savory[\s\S]*?snack:[\s\S]*?sweet[\s\S]*?savory/);
  assert.match(js, /fieldset\.hidden=true/);
  assert.match(js, /taste:recipeChoiceValue\('data-recipe-taste'\)/);
  assert.match(js, /currentRecipeContext\.taste=renderRecipeTasteChoices/);
});

test('Kitchen blocks use persistent RUDI collapse state', () => {
  assert.match(js, /selector:'#productsListCard',key:'kitchen-products'/);
  assert.match(js, /selector:'#recipeIdeasCard',key:'kitchen-recipes'/);
  assert.match(js, /setBlockCollapsed\(key,collapsed\)/);
});

test('recipe text stays independent of the optional illustration', () => {
  assert.match(js, /function renderRecipeSuggestions\(recipes\)/);
  assert.match(js, /function renderRecipeDetails\(recipe,selectedId/);
  assert.match(js, /mountRecipePhoto\(details,recipe\)/);
  assert.match(js, /if\(!blob\|\|!figure\.isConnected\)\{figure\.remove\(\);return\}/);
  assert.match(css, /\/\* Kitchen recipe generator \*\//);
});


test('market ticker setting is visible only on Home', () => {
  assert.match(js, /marketTickerSetting\.hidden=next!=='home'/);
  assert.match(css, /body:not\(\[data-app-tab="home"\]\) \.market-ticker-setting/);
});

test('Photos taps do not scale the whole album card and memory like has a larger hit area', () => {
  assert.doesNotMatch(css, /\.daily-card:active,\.shared-album-card:active\{transform:scale\(\.992\)\}/);
  assert.match(css, /body\[data-app-tab="photos"\] \.shared-album-card:active[\s\S]*?transform:none!important/);
  assert.match(css, /body\[data-app-tab="photos"\] \.shared-album-memory-reaction \.reaction-button\{[\s\S]*?width:38px;[\s\S]*?height:38px/);
});


test('recipe requests are split into suggestions and detail', () => {
  assert.match(js, /operation:'suggestions'/);
  assert.match(js, /operation:'detail'/);
  assert.match(js, /currentRecipeContext/);
  assert.match(js, /recipeDetailCache/);
  assert.match(js, /Готовлю подробный рецепт/);
});


test('recipe cache survives app restarts while explicit generation requests fresh recipes', () => {
  assert.match(js, /RECIPE_CACHE_TTL_MS=7\*DAY/);
  assert.match(js, /RECIPE_CACHE_MAX_ENTRIES=8/);
  assert.match(js, /localStorage\.getItem\(recipeCacheStorageKey\(\)\)/);
  assert.match(js, /localStorage\.setItem\(recipeCacheStorageKey\(\)/);
  assert.match(js, /recentRecipeTitles\(limit=24\)/);
  assert.match(js, /excludeTitles:recentRecipeTitles\(24\)/);
  assert.match(js, /restoreRecipeCacheEntry\(latestCachedRecipe\)/);
  assert.match(js, /Последние рецепты восстановлены из кэша/);
  const generator = js.slice(js.indexOf('function setupRecipeGenerator'), js.indexOf('function renderLatestUpdate'));
  assert.doesNotMatch(generator, /findRecipeCacheEntry\(context\)/);
});

test('saved recipes are placed in Kitchen after the recipe generator', () => {
  const generator = html.indexOf('id="recipeIdeasCard"');
  const recipes = html.indexOf('data-saves-category="recipe"');
  const saves = html.indexOf('id="savesPage"');
  const forDi = html.indexOf('id="forDiPage"');
  assert.ok(generator >= 0 && recipes > generator && recipes < saves);
  assert.doesNotMatch(html.slice(saves, forDi), /data-saves-category="recipe"/);
  assert.match(js, /Promise\.resolve\(window\.RUDI_SAVES\?\.load\?\.\(\)\)/);
  assert.match(pwa, /tab:isRecipe\?'products':'saves'/);
});

test('fasting tracker button is removed from Kitchen without removing the tracker itself', () => {
  const kitchenStart=html.indexOf('id="productsPage"');
  const fastingPage=html.indexOf('id="fastingPage"');
  const kitchen=html.slice(kitchenStart,fastingPage);
  assert.doesNotMatch(kitchen, /id="fastingTrackerOpen"/);
  assert.doesNotMatch(kitchen, /Трекер голодания/);
  assert.match(html, /id="fastingProfileButton"/);
  assert.match(html, /id="fastingPage"/);
  assert.doesNotMatch(html, /gemini\.google\.com\/share\/a09a924c005c/);
});

test('recipe UI has no fake daily AI limit message', () => {
  assert.doesNotMatch(js, /Бесплатный лимит ИИ на сегодня закончился/);
  assert.match(js, /ИИ временно занят\. Попробуй ещё раз через несколько секунд/);
});


test('recipe actions use cooking mode and saved recipes keep servings', () => {
  const details = js.slice(js.indexOf('function renderRecipeDetails'), js.indexOf('function recipeErrorText'));
  assert.doesNotMatch(details, /В покупки/);
  assert.match(details, /recipe-cook-start/);
  assert.match(js, /window\.RUDI_RECIPE_COOKING=\{/);
  assert.match(pwa, /saved-recipe-servings/);
  assert.match(pwa, /saved-recipe-cook-start/);
  assert.match(pwa, /RUDI_RECIPE_COOKING\?\.open/);
  assert.match(pwaCss, /\.saved-recipe-actions/);
});

test('recipe time choices stay inside iPhone width', () => {
  assert.match(css, /@media\(max-width:430px\)\{[\s\S]*?\.recipe-time-row\{[\s\S]*?grid-template-columns:repeat\(3,minmax\(0,1fr\)\)!important/);
});


test('Kitchen keeps Products tab but names the inner list Basket', () => {
  assert.match(html, /data-kitchen-view="products"[^>]*>Продукты<\/button>/);
  assert.match(html, /id="productsListCard"[\s\S]*?<strong>Корзина<\/strong>/);
});
