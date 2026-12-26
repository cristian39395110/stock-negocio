const crypto=require('crypto');
const sessions=new Map(),phones=new Map(),joins=new Map();
const random=()=>crypto.randomBytes(32).toString('base64url');
const hash=s=>crypto.createHash('sha256').update(String(s)).digest('hex');
function remove(s){sessions.delete(s.id);joins.delete(s.joinHash);if(s.phoneHash)phones.delete(s.phoneHash);}
function prune(){for(const s of sessions.values())if(s.expires<Date.now())remove(s);}
function create(req){
  prune();for(const s of [...sessions.values()])if(s.user===req.usuario.id&&s.tenant===req.forrajeriaId)remove(s);
  const join=random(),s={id:crypto.randomUUID(),tenant:req.forrajeriaId,user:req.usuario.id,auth:hash(req.headers.authorization),joinHash:hash(join),expires:Date.now()+10*60000,events:[],seen:new Set(),seq:0};
  sessions.set(s.id,s);joins.set(s.joinHash,s);return {id:s.id,token:join,venceEl:new Date(s.expires).toISOString()};
}
function own(req){prune();const s=sessions.get(req.params.id);if(!s||s.tenant!==req.forrajeriaId||s.user!==req.usuario.id||s.auth!==hash(req.headers.authorization))throw new Error('Sesión de escáner inválida o vencida.');return s;}
function pair(token){prune();const s=joins.get(hash(token));if(!s||s.phoneHash)throw new Error('El QR venció o ya fue utilizado.');const phone=random();s.phoneHash=hash(phone);phones.set(s.phoneHash,s);joins.delete(s.joinHash);return {token:phone,venceEl:new Date(s.expires).toISOString()};}
function send(token,body){prune();const s=phones.get(hash(token));if(!s)throw new Error('Escáner desconectado o vencido.');
  if(!/^[\w-]{8,80}$/.test(body.eventId||'')||!String(body.codigo||'').trim()||String(body.codigo).length>100)throw new Error('Lectura inválida.');
  if(s.seen.has(body.eventId))return {duplicado:true};
  if(s.events.length>=300||s.seen.size>=3000)throw new Error('Cola de lecturas llena. Reconectá el escáner.');
  s.seen.add(body.eventId);s.events.push({id:++s.seq,codigo:String(body.codigo).trim()});return {ok:true};
}
function poll(req){const s=own(req),after=Number(req.query.desde||0);if(!Number.isInteger(after)||after<0||after>s.seq)throw new Error('Secuencia inválida.');s.events=s.events.filter(e=>e.id>after);return {eventos:s.events,conectado:!!s.phoneHash,venceEl:new Date(s.expires).toISOString()};}
module.exports={create,pair,send,poll,close:req=>remove(own(req))};
