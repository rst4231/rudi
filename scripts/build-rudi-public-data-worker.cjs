'use strict';
// Compile only three explicitly allowed public modules; no database/auth runtime is bundled.
const fs=require('node:fs');
const path=require('node:path');
const repo=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(repo,p),'utf8');
const ids=['weather-months.cjs','weather.cjs','market-ticker.cjs'];
const modules=ids.map(id=>JSON.stringify('./'+id)+':(module,require)=>{\n'+read('api/'+id)+'\n}').join(',\n');
const worker=read('cloudflare/rudi-public-data-worker.mjs');
const imports="import weather from '../api/weather.cjs';\nimport market from '../api/market-ticker.cjs';";
if(!worker.startsWith(imports))throw Error('Unexpected public Worker dependencies');
const bundled='const factories={'+modules+'};\n'+
 'const modules=Object.create(null);\n'+
 "function load(id){if(!Object.hasOwn(factories,id))throw Error('Unsupported Worker module');if(modules[id])return modules[id].exports;const m=modules[id]={exports:{}};factories[id](m,load);return m.exports;}\n"+
 "const weather=load('./weather.cjs');const market=load('./market-ticker.cjs');\n"+
 worker.slice(imports.length);
if(process.argv[2])fs.writeFileSync(process.argv[2],bundled);else process.stdout.write(bundled);
