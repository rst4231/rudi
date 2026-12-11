const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync(require('node:path').join(__dirname,'../public/app.js'),'utf8');
test('sign-in has no submit button and auto-checks valid-length inputs',()=>{
  const login=source.slice(source.indexOf('      function showRudiPinLogin('),source.indexOf('      async function ensureTelegramPin('));
  assert.doesNotMatch(login,/button\.textContent='Войти'/);
  assert.match(login,/input\.value\.length===6&&!checking/);
  assert.match(login,/Неверный PIN-код/);
});
