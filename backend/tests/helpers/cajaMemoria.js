// Adaptador exclusivo de pruebas. Nunca abre conexiones ni escribe en MySQL.
// Ejecuta el SQL de lectura real en SQLite y los servicios reales sobre modelos adaptados.
const {DatabaseSync}=require('node:sqlite');
const assert=require('node:assert/strict');
module.exports=function crearMemoria(adicionales={}){
  const db=require('../../src/config/database'),models={...require('../../src/models'),...adicionales};
  const sqlite=new DatabaseSync(':memory:');
  sqlite.function('CONCAT',{varargs:true},(...args)=>args.join(''));
  sqlite.function('IF',(cond,a,b)=>cond?a:b);
  const tables=new Map();
  db.getQueryInterface().describeTable=async table=>Object.fromEntries(sqlite.prepare(`PRAGMA table_info("${table}")`).all().map(c=>[c.name,{type:c.type}]));
  const val=v=>v instanceof Date?v.toISOString():typeof v==='boolean'?Number(v):typeof v==='object'&&v!==null?JSON.stringify(v):v;
  const quote=s=>'"'+s.replaceAll('"','""')+'"';
  const run=(sql,params={})=>{
    const names=[...new Set([...sql.matchAll(/:([a-zA-Z]\w*)/g)].map(m=>m[1]))];
    const bindings=Object.fromEntries(names.map(n=>[n,val(params[n]??null)]));
    return sqlite.prepare(sql).all(bindings).map(r=>({...r}));
  };
  let chain=Promise.resolve();
  db.transaction=async(options,fn)=>{
    if(typeof options==='function')fn=options;
    const prev=chain;let release;chain=new Promise(r=>release=r);await prev;
    sqlite.exec('BEGIN');
    try{const result=await fn({LOCK:{UPDATE:'UPDATE'}});sqlite.exec('COMMIT');return result;}
    catch(e){sqlite.exec('ROLLBACK');throw e;}finally{release();}
  };
  db.query=async(sql,options)=>run(sql,options.replacements);
  for(const [name,model] of Object.entries(models)){
    const attrs=model.rawAttributes,table=model.tableName;
    if(!tables.has(table)){
      sqlite.exec(`CREATE TABLE ${quote(table)} (${Object.keys(attrs).map(k=>`${quote(k)} ${k==='id'?'INTEGER PRIMARY KEY AUTOINCREMENT':attrs[k].type.key==='INTEGER'||attrs[k].type.key==='BOOLEAN'?'INTEGER':'TEXT'}`).join(',')})`);
      tables.set(table,model);
    }
    const where=conditions=>{
      const entries=Object.entries(conditions||{});
      for(const [,v] of entries)assert.ok(v===null||['string','number','boolean'].includes(typeof v),'Filtro soportado por adaptador');
      return {sql:entries.map(([k,v],i)=>`${quote(k)} ${v===null?'IS NULL':`=:p${i}`}`).join(' AND ')||'1=1',params:Object.fromEntries(entries.map(([,v],i)=>[`p${i}`,v]))};
    };
    const hydrate=(row,options={})=>{
      if(!row)return null;
      if(adicionales[name])for(const [k,a] of Object.entries(attrs))if(a.type.key==='JSON'&&typeof row[k]==='string')row[k]=JSON.parse(row[k]);
      for(const [k,a] of Object.entries(attrs))if(a.type.key==='BOOLEAN'&&row[k]!==null)row[k]=Boolean(row[k]);
      if(options.include){for(const inc of options.include){
        if(inc.as==='detalles')row.detalles=run('SELECT * FROM detalles_venta WHERE ventaId=:id',{id:row.id}).map(r=>models.DetalleVenta._hydrate(r));
      }}
      Object.defineProperties(row,{
        toJSON:{value:()=>Object.fromEntries(Object.entries(row).filter(([k])=>k!=='detalles').concat(row.detalles?[['detalles',row.detalles.map(r=>r.toJSON())]]:[]))},
        save:{value:async()=>{const keys=Object.keys(attrs).filter(k=>k!=='id');sqlite.prepare(`UPDATE ${quote(table)} SET ${keys.map(k=>`${quote(k)}=?`).join(',')} WHERE id=?`).run(...keys.map(k=>val(row[k]??null)),row.id);return row;}},
        update:{value:async body=>{Object.assign(row,body);await row.save();return row;}}
      });return row;
    };
    model._hydrate=hydrate;
    model.findAll=async(options={})=>{
      const w=where(options.where),order=(options.order||[]).map(([k,d])=>`${quote(k)} ${d}`).join(',');
      return run(`SELECT * FROM ${quote(table)} WHERE ${w.sql}${order?' ORDER BY '+order:''}${options.limit?' LIMIT '+Number(options.limit):''}`,w.params).map(r=>hydrate(r,options));
    };
    model.findOne=async options=>(await model.findAll({...options,limit:1}))[0]||null;
    model.findByPk=async(id,options)=>model.findOne({...options,where:{id:Number(id)}});
    model.create=async(body,options={})=>{
      const defaults=Object.fromEntries(Object.entries(attrs).filter(([,a])=>a.defaultValue!==undefined).map(([k,a])=>[k,a.defaultValue]));
      const row={...defaults,createdAt:new Date(),updatedAt:new Date(),...body};
      const keys=Object.keys(row).filter(k=>attrs[k]&&(!options.fields||options.fields.includes(k)||k==='createdAt'||k==='updatedAt'));
      const r=sqlite.prepare(`INSERT INTO ${quote(table)} (${keys.map(quote).join(',')}) VALUES (${keys.map(()=>'?').join(',')})`).run(...keys.map(k=>val(row[k])));
      return model.findByPk(Number(r.lastInsertRowid));
    };
    model.count=async options=>(await model.findAll(options)).length;
  }
  const express=require('express'),jwt=require('jsonwebtoken');
  const app=express();app.use(express.json());
  const autenticar=require('../../src/middlewares/autenticar');
  const tenant=require('../../src/middlewares/tenantMiddleware');
  app.get('/api/auth/me',autenticar,(req,res)=>res.json({ok:true,usuario:req.usuario}));
  app.get('/api/auth/licencia-offline',autenticar,tenant,require('../../src/controllers/authController').obtenerLicenciaOffline);
  app.get('/api/productos',autenticar,tenant,async(req,res)=>{
    const rows=await models.Producto.findAll({where:{forrajeriaId:req.forrajeriaId}});
    const productos=await Promise.all(rows.map(async p=>({...p.toJSON(),presentaciones:(await models.PresentacionProducto.findAll({where:{productoId:p.id}})).map(pr=>({...pr.toJSON(),codigos:[]}))})));
    res.json({ok:true,productos});
  });
  app.use('/api/cajas',require('../../src/routes/cajaRoutes'));
  app.use('/api/ventas',require('../../src/routes/ventaRoutes'));
  const token=u=>jwt.sign({id:u.id},process.env.JWT_SECRET||'super_secret_jwt_key_saas_forrajerias_2026_xyz!');
  return {db,models,sqlite,app,token,run};
};
