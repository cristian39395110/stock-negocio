const db = require('../config/database');
const { QueryTypes, Transaction } = require('sequelize');
const { Caja, Forrajeria, MovimientoCaja } = require('../models');
const D = require('./cantidadesService');

const centavos = value => {
  const s = String(value ?? 0);
  return s.startsWith('-') ? -D.money(s.slice(1)) : D.money(s);
};
const importe = value => {
  const n = D.money(value);
  if (n > 999999999999n) throw new Error('El importe supera el máximo permitido.');
  return n;
};
function pagina(value) {
  const n = Number(value ?? 1);
  if (!Number.isSafeInteger(n) || n < 1 || n > 1000000) throw new Error('Página inválida.');
  return n;
}
function tenantValido(tenant) {
  if (!Number.isSafeInteger(tenant) || tenant <= 0) throw new Error('Seleccioná un negocio válido.');
}
function observaciones(value) {
  if(value===undefined||value===null)return '';
  if(typeof value!=='string'||value.length>2000)throw new Error('Las observaciones deben tener hasta 2000 caracteres.');
  return value.trim();
}
const participantes = `(
 c.usuarioIdApertura=:usuario OR c.usuarioIdCierre=:usuario
 OR EXISTS (SELECT 1 FROM movimientos_caja m WHERE m.cajaId=c.id AND m.forrajeriaId=c.forrajeriaId AND m.usuarioId=:usuario)
 OR EXISTS (SELECT 1 FROM ventas v WHERE v.cajaId=c.id AND v.forrajeriaId=c.forrajeriaId AND (v.usuarioId=:usuario OR v.anuladaPorUsuarioId=:usuario)))`;
const visible = usuario => usuario.rol === 'vendedor' ? ` AND (c.estado='abierta' OR ${participantes})` : '';
const lectura = fn => db.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ }, fn);
async function admiteMedioPago(transaction) {
  // Sólo inspección: no crea ni modifica columnas. Compatible con la migración pendiente.
  const columnas=await db.getQueryInterface().describeTable('movimientos_caja',{transaction});
  return Boolean(columnas.medioPago);
}
async function query(sql, replacements, transaction) {
  return db.query(sql, { replacements, transaction, type: QueryTypes.SELECT });
}
const cabecera = `SELECT c.*, a.nombre AS nombreApertura, z.nombre AS nombreCierre
 FROM cajas c LEFT JOIN usuarios a ON a.id=c.usuarioIdApertura AND a.forrajeriaId=c.forrajeriaId
 LEFT JOIN usuarios z ON z.id=c.usuarioIdCierre AND z.forrajeriaId=c.forrajeriaId`;
function presentar(c) {
  return { ...c, usuarioApertura: { id:c.usuarioIdApertura, nombre:c.nombreApertura },
    usuarioCierre: c.usuarioIdCierre ? { id:c.usuarioIdCierre, nombre:c.nombreCierre } : null,
    totalVendido:D.fixed(centavos(c.totalVentasEfectivo)+centavos(c.totalVentasDigital),2) };
}
async function cargar(tenant, usuario, id, page, transaction) {
  const replacements = { tenant, usuario:usuario.id, id, limite:20, offset:(pagina(page)-1)*20 };
  const [row] = await query(`${cabecera} WHERE c.forrajeriaId=:tenant AND c.id=:id${visible(usuario)}`, replacements, transaction);
  if (!row) throw new Error('Caja no encontrada o sin permiso para consultar este turno.');
  const caja = presentar(row);
  const admiteMedios=await admiteMedioPago(transaction);
  const medioManual=admiteMedios?"COALESCE(m.medioPago,'efectivo')":"'efectivo'";
  const manuales=await query(`SELECT ${medioManual} AS medioPago,
    SUM(IF(m.tipo='ingreso',m.monto,0)) AS ingresos,
    SUM(IF(m.tipo='egreso',m.monto,0)) AS egresos
    FROM movimientos_caja m WHERE m.forrajeriaId=:tenant AND m.cajaId=:id GROUP BY ${medioManual}`,replacements,transaction);
  caja.movimientosManualesDigitales=['transferencia','billetera_virtual'].map(medioPago=>{
    const fila=manuales.find(m=>m.medioPago===medioPago);
    return {medioPago,ingresos:D.fixed(centavos(fila?.ingresos),2),egresos:D.fixed(centavos(fila?.egresos),2)};
  });
  caja.admiteMovimientosDigitales=admiteMedios;
  const medios = await query(`SELECT medioPago, SUM(total) AS total,
    SUM(COALESCE(montoTransferencia,0)) AS transferenciaMixta,
    SUM(IF(medioPago='mixto' AND montoEfectivo IS NULL,1,0)) AS mixtosSinDesglose FROM ventas
    WHERE forrajeriaId=:tenant AND cajaId=:id
    AND (estado='confirmada' OR (:cierre IS NOT NULL AND fechaAnulacion>:cierre)) GROUP BY medioPago`,
    {...replacements,cierre:row.fechaCierre},transaction);
  const porMedio = Object.fromEntries(medios.map(m=>[m.medioPago,centavos(m.total)]));
  const mixtas=medios.find(m=>m.medioPago==='mixto');
  const efectivo=centavos(row.totalVentasEfectivo), digital=centavos(row.totalVentasDigital);
  // La parte por transferencia de los pagos mixtos se suma a "Transferencia".
  const transferencia=(porMedio.transferencia||0n)+centavos(mixtas?.transferenciaMixta);
  caja.resumen = { dineroInicial:row.saldoInicial, ventasEfectivo:D.fixed(efectivo,2),
    ventasTransferencia:D.fixed(transferencia,2), ventasOtros:D.fixed(digital-transferencia,2),
    ingresos:row.totalIngresos, egresos:row.totalEgresos, totalVendido:caja.totalVendido,
    efectivoEsperado:row.saldoFinalEsperado,
    // Fiado: mercadería entregada sin cobrar. No suma al efectivo ni al total cobrado del turno.
    ventasFiado:D.fixed(porMedio.fiado||0n,2) };
  caja.advertencias=[];
  if(Number(mixtas?.mixtosSinDesglose)>0) caja.advertencias.push('Este turno contiene pagos mixtos históricos sin desglose: el sistema anterior los registró como digitales. No se puede determinar su parte en efectivo.');
  const sum=Object.entries(porMedio).filter(([m])=>m!=='fiado').reduce((a,[,b])=>a+b,0n);
  if(sum!==efectivo+digital) caja.advertencias.push('Las ventas históricas no coinciden con los acumulados guardados. Se conserva el saldo registrado del turno.');
  const esperado=centavos(row.saldoInicial)+efectivo+centavos(row.totalIngresos)-centavos(row.totalEgresos);
  if(esperado!==centavos(row.saldoFinalEsperado)) caja.advertencias.push('El efectivo esperado guardado no coincide con la fórmula. Revisá los registros antes de rendir.');
  // UNION ALL conserva ventas y anulaciones como eventos distintos, sin crear movimientos manuales.
  // Efecto en el cajón: todo si fue en efectivo; en un pago mixto, solo su parte en efectivo.
  const efectoVenta="IF(v.medioPago='efectivo',v.total,IF(v.medioPago='mixto',COALESCE(v.montoEfectivo,0),0))";
  const eventos=`SELECT CONCAT('venta-',v.id) AS id,v.createdAt AS fecha,'Venta' AS tipo,v.numeroVenta AS descripcion,
    u.nombre AS responsable,v.medioPago,v.total AS importe,${efectoVenta} AS efectoEfectivo,
    v.montoEfectivo,v.montoTransferencia
    FROM ventas v LEFT JOIN usuarios u ON u.id=v.usuarioId AND u.forrajeriaId=v.forrajeriaId
    WHERE v.forrajeriaId=:tenant AND v.cajaId=:id
    UNION ALL SELECT CONCAT('anulacion-',v.id),v.fechaAnulacion,'Anulación / devolución',v.observaciones,u.nombre,v.medioPago,-v.total,
    IF(:cierre IS NULL OR v.fechaAnulacion<=:cierre,-${efectoVenta},0),v.montoEfectivo,v.montoTransferencia
    FROM ventas v LEFT JOIN usuarios u ON u.id=v.anuladaPorUsuarioId AND u.forrajeriaId=v.forrajeriaId
    WHERE v.forrajeriaId=:tenant AND v.cajaId=:id AND v.estado='anulada'
    UNION ALL SELECT CONCAT('movimiento-',m.id),m.createdAt,IF(m.tipo='ingreso','Ingreso adicional','Gasto / retiro'),m.motivo,u.nombre,${medioManual},m.monto,IF(${medioManual}='efectivo',IF(m.tipo='ingreso',m.monto,-m.monto),0),NULL,NULL
    FROM movimientos_caja m LEFT JOIN usuarios u ON u.id=m.usuarioId AND u.forrajeriaId=m.forrajeriaId
    WHERE m.forrajeriaId=:tenant AND m.cajaId=:id`;
  const params={...replacements,cierre:row.fechaCierre};
  const [{total}] = await query(`SELECT COUNT(*) AS total FROM (${eventos}) eventos`,params,transaction);
  const registros=await query(`SELECT * FROM (${eventos}) eventos ORDER BY fecha DESC,id DESC LIMIT :limite OFFSET :offset`,params,transaction);
  return { caja, movimientos:{ registros,total:Number(total),pagina:pagina(page),porPagina:20 } };
}
async function actual(tenant,usuario,page) {
  tenantValido(tenant);
  return lectura(async transaction=>{
    const caja=await Caja.findOne({where:{forrajeriaId:tenant,estado:'abierta'},transaction});
    return caja ? {hayCajaAbierta:true,...await cargar(tenant,usuario,caja.id,page,transaction)} : {hayCajaAbierta:false,caja:null};
  });
}
async function detalle(tenant,usuario,id,page) {
  tenantValido(tenant);
  return lectura(transaction=>cargar(tenant,usuario,id,page,transaction));
}
async function historial(tenant,usuario,page) {
  tenantValido(tenant);page=pagina(page);
  return lectura(async transaction=>{
    // Historial del vendedor: sólo turnos en los que participó, incluso si otro usuario cerró.
    const filtro=usuario.rol==='vendedor'?` AND ${participantes}`:'';
    const params={tenant,usuario:usuario.id,limite:10,offset:(page-1)*10};
    const [{total}]=await query(`SELECT COUNT(*) AS total FROM cajas c WHERE c.forrajeriaId=:tenant${filtro}`,params,transaction);
    const rows=await query(`${cabecera} WHERE c.forrajeriaId=:tenant${filtro} ORDER BY c.fechaApertura DESC,c.id DESC LIMIT :limite OFFSET :offset`,params,transaction);
    return {cajas:rows.map(presentar),total:Number(total),pagina:page,porPagina:10};
  });
}
async function escribir(tenant,fn) {
  tenantValido(tenant);
  return db.transaction(async transaction=>{
    // Mismo orden de bloqueo que Ventas: negocio, luego caja. Serializa incluso la primera apertura.
    const negocio=await Forrajeria.findByPk(tenant,{transaction,lock:transaction.LOCK.UPDATE});
    if(!negocio)throw new Error('Negocio inexistente.');
    return fn(transaction);
  });
}
async function abierta(tenant,id,transaction) {
  const caja=await Caja.findOne({where:{id,forrajeriaId:tenant,estado:'abierta'},transaction,lock:transaction.LOCK.UPDATE});
  if(!caja)throw new Error('La caja ya está cerrada o no pertenece a tu negocio. Actualizá la pantalla.');
  return caja;
}
async function abrir(tenant,usuario,body) {
  const saldo=importe(body.saldoInicial),nota=observaciones(body.observaciones);
  return escribir(tenant,async transaction=>{
    if(await Caja.findOne({where:{forrajeriaId:tenant,estado:'abierta'},transaction,lock:transaction.LOCK.UPDATE}))throw new Error('Ya existe una caja abierta. Cerrala antes de iniciar otro turno.');
    return Caja.create({forrajeriaId:tenant,usuarioIdApertura:usuario.id,saldoInicial:D.fixed(saldo,2),saldoFinalEsperado:D.fixed(saldo,2),totalVentasEfectivo:0,totalVentasDigital:0,totalIngresos:0,totalEgresos:0,estado:'abierta',fechaApertura:new Date(),observaciones:nota||null},{transaction});
  });
}
async function movimiento(tenant,usuario,id,body) {
  if(!['ingreso','egreso'].includes(body.tipo))throw new Error('Elegí ingreso o egreso.');
  if(!['efectivo','transferencia','billetera_virtual'].includes(body.medioPago))throw new Error('Seleccioná un medio de pago válido: efectivo, transferencia o billetera virtual.');
  const monto=importe(body.monto),motivo=String(body.motivo||'').trim();
  if(!monto||!motivo||motivo.length>255)throw new Error('Ingresá un importe mayor a cero y un motivo de hasta 255 caracteres.');
  return escribir(tenant,async transaction=>{
    const caja=await abierta(tenant,id,transaction),ingreso=body.tipo==='ingreso';
    const admiteMedios=await admiteMedioPago(transaction);
    if(!admiteMedios&&body.medioPago!=='efectivo')throw new Error('Los movimientos por transferencia o billetera virtual todavía no están habilitados. No se registró el movimiento.');
    const data={forrajeriaId:tenant,cajaId:caja.id,usuarioId:usuario.id,tipo:body.tipo,monto:D.fixed(monto,2),motivo};
    if(admiteMedios)data.medioPago=body.medioPago;
    await MovimientoCaja.create(data,{transaction,fields:Object.keys(data)});
    // Los acumulados históricos de Caja siguen representando exclusivamente efectivo.
    if(body.medioPago==='efectivo'){
      const campo=ingreso?'totalIngresos':'totalEgresos';
      caja[campo]=D.fixed(centavos(caja[campo])+monto,2);
      caja.saldoFinalEsperado=D.fixed(centavos(caja.saldoFinalEsperado)+(ingreso?monto:-monto),2);
      await caja.save({transaction});
    }
    return caja;
  });
}
async function cerrar(tenant,usuario,id,body) {
  const real=importe(body.saldoFinalReal),nota=observaciones(body.observaciones);
  return escribir(tenant,async transaction=>{
    const caja=await abierta(tenant,id,transaction),esperado=centavos(caja.saldoFinalEsperado);
    if(body.esperadoConfirmado===undefined||centavos(body.esperadoConfirmado)!==esperado)throw new Error('La caja cambió desde que revisaste el resumen. Actualizá y confirmá nuevamente la rendición.');
    if(body.resumenConfirmado && ['totalVentasEfectivo','totalVentasDigital','totalIngresos','totalEgresos'].some(k=>centavos(body.resumenConfirmado[k])!==centavos(caja[k])))throw new Error('Los movimientos cambiaron desde que revisaste el resumen. Actualizá y confirmá nuevamente la rendición.');
    caja.saldoFinalReal=D.fixed(real,2);caja.diferencia=D.fixed(real-esperado,2);
    caja.estado='cerrada';caja.fechaCierre=new Date();caja.usuarioIdCierre=usuario.id;
    if(nota)caja.observaciones=[caja.observaciones,`Cierre: ${nota}`].filter(Boolean).join('\n');
    await caja.save({transaction});return caja;
  });
}
module.exports={actual,detalle,historial,abrir,movimiento,cerrar,centavos,importe,admiteMedioPago};
