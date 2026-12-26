const express = require("express");
const router = express.Router();
const reporteController = require("../controllers/reporteController");
const autenticar = require("../middlewares/autenticar");
const tenantMiddleware = require("../middlewares/tenantMiddleware");
const permitirRoles = require("../middlewares/permitirRoles");

router.use(autenticar);
router.use(tenantMiddleware);
// Solo Dueño o Superadmin pueden ver costos, márgenes y ganancias del negocio
router.use(permitirRoles("dueño", "superadmin"));
router.get('/comercial',reporteController.comercial);
router.get('/ventas/:id',reporteController.detalleVenta);

router.get("/ganancias", reporteController.obtenerResumenGanancias);
router.get("/productos-top", reporteController.productosMasVendidos);
router.get('/exportar', async(req,res,next)=>{
  try {
    const {Producto,Venta,DetalleVenta,Caja,Proveedor}=require('../models');
    const where={forrajeriaId:req.forrajeriaId};
    const [productos,ventas,cajas,proveedores]=await Promise.all([
      Producto.findAll({where}),Venta.findAll({where,include:[{model:DetalleVenta,as:'detalles'}]}),Caja.findAll({where}),Proveedor.findAll({where})
    ]);
    res.json({ok:true,exportadoEl:new Date().toISOString(),forrajeriaId:req.forrajeriaId,productos,ventas,cajas,proveedores});
  } catch(e){next(e);}
});

module.exports = router;
