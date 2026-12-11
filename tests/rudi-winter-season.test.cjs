const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const script=fs.readFileSync(require('node:path').join(__dirname,'../public/index.html'),'utf8').match(/<script id="rudiWinterTreeSeason">([\s\S]*?)<\/script>/)[1];
test('home decorations run through January 11 in Moscow time',()=>{
  let now, refresh;
  const tree={hidden:true};
  vm.runInNewContext(script,{
    Date:{parse:Date.parse,now:()=>now??Date.parse('2026-12-11T00:00:00+03:00')},
    document:{getElementById:id=>id==='rudiWinterTree'?tree:null,addEventListener(){}},
    window:{addEventListener:(event,fn)=>{if(event==='pageshow')refresh=fn}},
    clearTimeout(){},setTimeout(){},
  });
  assert.equal(tree.hidden,false);
  now=Date.parse('2027-01-11T23:59:59+03:00'); refresh(); assert.equal(tree.hidden,false);
  now=Date.parse('2027-01-12T00:00:00+03:00'); refresh(); assert.equal(tree.hidden,true);
});
