const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('public/home-reference-layout.js','utf8').split('// RUDI seasonal home decorations: fixed holiday window, Moscow time.')[1];
function simulate(at){
 let now=Date.parse(at),timer,delay;const listeners={};const dataset={};
 const document={body:{dataset},hidden:false,addEventListener:(name,fn)=>listeners[name]=fn};
 const window={addEventListener:(name,fn)=>listeners[name]=fn};
 vm.runInNewContext(source,{document,window,Date:{now:()=>now,parse:Date.parse},clearTimeout:()=>{timer=null},setTimeout:(fn,ms)=>{timer=fn;delay=ms;return 1}});
 return {dataset,delay:()=>delay,setDate:at=>{now=Date.parse(at)},resume:()=>listeners.visibilitychange(),fire:()=>timer?.()};
}
test('holiday is visible from December 9 through January 7 in Moscow, then expires',()=>{
 assert.equal(simulate('2026-12-08T20:59:59Z').dataset.rudiNewYear,undefined);
 assert.equal(simulate('2026-12-08T21:00:00Z').dataset.rudiNewYear,'1');
 const s=simulate('2027-01-07T20:59:59Z');assert.equal(s.dataset.rudiNewYear,'1');assert.equal(s.delay(),1000);
 s.setDate('2027-01-07T21:00:00Z');s.fire();assert.equal(s.dataset.rudiNewYear,undefined);
 assert.equal(simulate('2027-01-07T21:00:00Z').dataset.rudiNewYear,undefined);
 const resumed=simulate('2026-12-09T10:00:00Z');resumed.setDate('2027-01-08T10:00:00Z');resumed.resume();assert.equal(resumed.dataset.rudiNewYear,undefined);
});
test('decoration is scoped to home, noninteractive and does not animate',()=>{
 const css=fs.readFileSync('public/home-reference-layout.css','utf8').split('/* Temporary festive styling:')[1];
 assert.match(css,/body\[data-app-tab="home"\]\[data-rudi-new-year="1"\] .home-dashboard-summary::after/);
 assert.match(css,/score-avatar-wrap::after/);
 assert.match(css,/pointer-events:none/);
 assert.doesNotMatch(css,/animation\s*:|@keyframes|https?:\/\/(?!www\.w3\.org)/);
});
