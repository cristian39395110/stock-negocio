const service=require('../services/escanerService');
const wrap=fn=>(req,res)=>{try{res.json({ok:true,...fn(req)});}catch(e){res.status(400).json({ok:false,mensaje:e.message});}};
exports.crear=wrap(req=>service.create(req));exports.vincular=wrap(req=>service.pair(req.body.token));
exports.enviar=wrap(req=>service.send(String(req.headers.authorization||'').replace(/^Bearer /,''),req.body));exports.leer=wrap(req=>service.poll(req));exports.cerrar=wrap(req=>{service.close(req);return {};});
