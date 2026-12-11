const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const js=fs.readFileSync('public/rudi-games.js','utf8');
const css=fs.readFileSync('public/rudi-games.css','utf8');
test('game block renders three distinct arcade SVG icons and still launches each game',()=>{
 const src=js.slice(js.indexOf('function syncHomeBlock()'),js.indexOf('function ensureShortcut()'));
 const icons=js.slice(js.indexOf('const homeArcadeIcons='),js.indexOf('function syncHomeBlock()'));
 const launches=[];let card,click,badges=0;
 const parent={};const note={parentElement:parent,after(el){assert.equal(el.id,'rudiHomeGamesBlock');el.parentElement=parent;el.previousElementSibling=this;}};
 const doc={body:{dataset:{appTab:'home'},classList:{contains:()=>true}},createElement(){return {hidden:false,dataset:{},setAttribute(){},addEventListener(_,fn){click=fn}}}};
 const sync=new Function('$','document','window','actor','open',icons+src+'\nreturn syncHomeBlock;')(id=>id==='dynamicHomeNoteTile'?note:card,doc,{RudiGameExtras:{renderBadges(){badges++}}},()=> 'Рустам',id=>launches.push(id));
 const create=doc.createElement;doc.createElement=()=>card=create();sync();
 assert.match(card.innerHTML,/class="rudi-arcade-head"/);
 const buttons=[...card.innerHTML.matchAll(/<button[^>]*data-home-game="([^"]+)"[^>]*>(.*?)<\/button>/g)];
 assert.deepEqual(buttons.map(b=>b[1]),['memory','thinking','battleship']);
 const drawings=buttons.map(b=>b[2].match(/<svg.*?<\/svg>/)?.[0]);
 assert.ok(drawings.every(s=>s?.includes('aria-hidden="true"')));assert.equal(new Set(drawings).size,3);
 assert.match(buttons[2][0],/id="rudiHomeBattleButton"/);
 for(const [,id] of buttons)click({target:{closest:()=>({dataset:{homeGame:id}})}});
 assert.deepEqual(launches,['memory','thinking','battleship']);assert.equal(badges,1);assert.equal(card.hidden,false);
 doc.body.dataset.appTab='finance';sync();assert.equal(card.hidden,true);
});
test('arcade styles are scoped to the home module and preserve focus and reduced-motion behavior',()=>{
 assert.match(css,/\.rudi-home-game-block \.rudi-home-game-grid\s*\{/);
 assert.match(css,/\.rudi-home-game-block .*:focus-visible/);
 assert.match(css,/@media\s*\(prefers-reduced-motion:no-preference\)/);
});

test('arcade header has one title and an upright illustrated gamepad',()=>{
 const head=js.match(/<header class="rudi-arcade-head".*?<\/header>/)?.[0];
 assert.ok(head);
 assert.match(head,/<h2>Игры<\/h2>/);
 assert.ok(!head.includes('МИНИ-АРКАДА'));
 const style=css.match(/\.rudi-arcade-controller svg\{([^}]+)\}/)?.[1];
 assert.ok(style && !style.includes('transform'));
 assert.match(js,/controller:'<path d="M37 24H83/);
});
