'use strict';
module.exports=async function retiredCryptoLive(req,res){res.setHeader('Cache-Control','no-store');return res.status(410).json({ok:false,error:'feature-retired'});};
