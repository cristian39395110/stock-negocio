const express = require("express");
const router = express.Router();
const proveedorController = require("../controllers/proveedorController");
const autenticar = require("../middlewares/autenticar");
const tenantMiddleware = require("../middlewares/tenantMiddleware");
const permitirRoles = require("../middlewares/permitirRoles");

router.use(autenticar);
router.use(tenantMiddleware);
router.use((req, res, next) => {
  if (!Number.isSafeInteger(req.forrajeriaId) || req.forrajeriaId <= 0) {
    return res.status(400).json({ok:false, mensaje:'Seleccioná un comercio válido.'});
  }
  next();
});

router.get("/", proveedorController.listarProveedores);
// Códigos de proveedor por producto (antes de "/:id" para que no se confundan con un proveedor).
router.get('/codigos', permitirRoles('dueño','superadmin'), proveedorController.listarCodigos);
router.post('/codigos', permitirRoles('dueño','superadmin'), proveedorController.agregarCodigo);
router.delete('/codigos/:id', permitirRoles('dueño','superadmin'), proveedorController.quitarCodigo);
router.post("/", permitirRoles("dueño", "superadmin"), proveedorController.crearProveedor);
router.put('/:id', permitirRoles('dueño','superadmin'), proveedorController.actualizarProveedor);

module.exports = router;
