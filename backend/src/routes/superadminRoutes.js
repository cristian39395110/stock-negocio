const express = require("express");
const router = express.Router();
const superadminController = require("../controllers/superadminController");
const promotorController = require("../controllers/promotorController");
const autenticar = require("../middlewares/autenticar");
const permitirRoles = require("../middlewares/permitirRoles");

router.use(autenticar);
router.use(permitirRoles("superadmin"));

router.get("/forrajerias", superadminController.listarForrajerias);
router.post("/forrajerias", superadminController.crearForrajeria);
router.put("/forrajerias/:id/estado", superadminController.cambiarEstadoManual);
router.post("/forrajerias/:id/dias-adicionales", superadminController.otorgarDiasAdicionales);
router.put("/forrajerias/:id/precio", superadminController.actualizarPrecioPlan);
router.put("/forrajerias/:id/rubro", superadminController.cambiarRubro);
router.put("/forrajerias/:id/vende-carne", superadminController.cambiarVendeCarne);
router.get("/dashboard", superadminController.metricasDashboard);
router.post("/forrajerias/:id/baja", superadminController.darDeBaja);
router.post("/forrajerias/:id/reactivar", superadminController.reactivar);
router.put("/forrajerias/:id/vencimiento", superadminController.cambiarVencimiento);
router.get("/configuracion", superadminController.obtenerConfiguracion);
router.put("/configuracion", superadminController.guardarConfiguracion);
// Entrar a un negocio solo para mirar, y contraseña del dueño.
router.post("/forrajerias/:id/mirar", superadminController.entrarAMirar);
router.put("/forrajerias/:id/clave-dueno", promotorController.cambiarClaveDueno);
// Estado de la copia diaria a Drive y eliminación definitiva de un negocio (pensada para los de prueba).
router.get("/respaldo", superadminController.estadoRespaldo);
router.get("/forrajerias/:id/eliminar", superadminController.resumenEliminar);
router.post("/forrajerias/:id/eliminar", superadminController.eliminarNegocio);
// Promotores: alta, pausa, clave, comisiones y meta del mes.
router.get("/promotores", promotorController.resumenAdmin);
router.post("/promotores", promotorController.crearPromotor);
router.put("/promotores/:id/estado", promotorController.cambiarEstado);
router.put("/promotores/:id/clave", promotorController.cambiarClavePromotor);
router.post("/comisiones/:id/pagar", promotorController.pagarComision);
router.put("/meta-promotores", promotorController.guardarMeta);
router.get('/pagos', async(req,res,next)=>{try{const {PagoSuscripcion}=require('../models');const pagos=await PagoSuscripcion.findAll({order:[['createdAt','DESC']],limit:200});res.json({ok:true,pagos});}catch(e){next(e);}});
router.get('/auditoria', async(req,res,next)=>{try{const {Auditoria}=require('../models');const auditoria=await Auditoria.findAll({order:[['createdAt','DESC']],limit:200});res.json({ok:true,auditoria});}catch(e){next(e);}});
router.post('/forrajerias/:id/pago-excepcional',async(req,res,next)=>{
  try{
    if(!req.body.motivo?.trim() || !req.body.referencia || !Number.isFinite(Number(req.body.monto)) || Number(req.body.monto)<=0) return res.status(400).json({ok:false,mensaje:'Importe, referencia única y motivo requeridos.'});
    const resultado=await require('../services/suscripcionService').registrarPagoAprobado({forrajeriaId:req.params.id,mercadoPagoPaymentId:`manual-${req.params.id}-${req.body.referencia}`,monto:Number(req.body.monto),esExcepcional:true,autorizadoPorUsuarioId:req.usuario.id,payloadRaw:{motivo:req.body.motivo}});
    res.json({ok:true,mensaje:'Pago excepcional registrado.',resultado});
  }catch(e){next(e);}
});

module.exports = router;
