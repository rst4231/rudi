'use strict';
const crypto=require('node:crypto');
const TTL=900;
const ACTORS=['Рустам','Диана'];
function issuePresenceToken(actor,{env=process.env,now=Date.now(),sessionExpiresAt}={}){
 const key=String(env.RUDI_PERSONAL_PRESENCE_EDGE_KEY||env.RUDI_PRESENCE_EDGE_KEY||'');
 if(!ACTORS.includes(actor)||! /^[a-f0-9]{64}$/.test(key))return null;
 // Only enable this path with the shared D1 primary; legacy migration modes remain on Vercel.
 if(env.RUDI_STORAGE_FORCE_D1!=='1'&&(env.RUDI_STORAGE_FORCE_VERCEL==='1'||env.RUDI_STORAGE_DYNAMIC_PRIMARY==='1'))return null;
 const iat=Math.floor(now/1000),exp=Math.min(iat+TTL,Number.isFinite(sessionExpiresAt)?sessionExpiresAt:iat+TTL);
 if(exp<=iat+30)return null;
 const payload=Buffer.from(JSON.stringify({v:1,aud:'rudi-presence',actor,iat,exp})).toString('base64url');
 const sig=crypto.createHmac('sha256',key).update(payload).digest('base64url');
 return {token:payload+'.'+sig,expiresAt:exp*1000};
}
module.exports={issuePresenceToken,TTL};
