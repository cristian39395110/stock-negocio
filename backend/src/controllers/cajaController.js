const service = require('../services/cajaService');
const wrap = (fn,status=200) => async (req,res) => {
  try { res.status(status).json({ok:true,...await fn(req)}); }
  catch(error) {
    if(error.name?.startsWith('Sequelize')) { console.error('Error interno de caja:',error);return res.status(500).json({ok:false,mensaje:'No se pudo completar la operación de caja. Actualizá la pantalla antes de reintentar.'}); }
    res.status(/no encontrada|sin permiso/.test(error.message)?404:400).json({ok:false,mensaje:error.message});
  }
};
exports.obtenerCajaActual=wrap(req=>service.actual(req.forrajeriaId,req.usuario,req.query.pagina));
exports.historialCajas=wrap(req=>service.historial(req.forrajeriaId,req.usuario,req.query.pagina));
exports.detalleCaja=wrap(req=>service.detalle(req.forrajeriaId,req.usuario,req.params.id,req.query.pagina));
exports.abrirCaja=wrap(async req=>({caja:await service.abrir(req.forrajeriaId,req.usuario,req.body),mensaje:'Caja abierta correctamente.'}),201);
exports.registrarMovimientoManual=wrap(async req=>({caja:await service.movimiento(req.forrajeriaId,req.usuario,req.params.id,req.body),mensaje:'Movimiento registrado.'}));
exports.cerrarCaja=wrap(async req=>({caja:await service.cerrar(req.forrajeriaId,req.usuario,req.params.id,req.body),mensaje:'Caja cerrada. Rendición guardada.'}));
