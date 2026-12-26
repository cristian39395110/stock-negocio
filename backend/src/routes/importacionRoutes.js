const express = require("express");
const router = express.Router();
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const importacionController = require("../controllers/importacionController");
const autenticar = require("../middlewares/autenticar");
const tenantMiddleware = require("../middlewares/tenantMiddleware");
const suscripcionMiddleware = require("../middlewares/suscripcionMiddleware");
const permitirRoles = require("../middlewares/permitirRoles");

// Configurar multer para almacenar temporalmente los archivos de importación
const uploadDir = path.resolve(__dirname, "../../uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `tenant-${req.forrajeriaId}-${uniqueSuffix}${path.extname(file.originalname).toLowerCase()}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // Límite 25MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if ([".xlsx", ".xls", ".csv", ".pdf"].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error("Formato no soportado. Suba archivos Excel (.xlsx, .xls), CSV o PDF."));
    }
  }
});

router.use(autenticar);
router.use(tenantMiddleware);
router.use(suscripcionMiddleware);
router.use(permitirRoles("dueño", "superadmin")); // Solo Dueño o Superadmin

// 1. Subida y análisis de archivo
router.post("/subir", upload.single("archivo"), importacionController.subirYAnalizarArchivo);

// 2. Selección de hoja Excel
router.post("/cambiar-hoja", require('../middlewares/archivoImportacionMiddleware'), importacionController.cambiarHojaExcel);

// 3. Vista previa obligatoria (simulación)
router.post("/vista-previa", require('../middlewares/archivoImportacionMiddleware'), importacionController.generarVistaPrevia);

// 4. Confirmación y ejecución
router.post("/confirmar", importacionController.confirmarImportacion);

// 5. Reversión de importación
router.post("/:id/revertir", importacionController.rollbackImportacion);

// 6. Historial de importaciones
router.get("/historial", importacionController.listarHistorialImportaciones);
router.get("/historial/:id", importacionController.obtenerDetalleImportacion);

// 7. Plantillas de mapeo por proveedor
router.post("/plantillas", importacionController.guardarPlantilla);
router.get("/plantillas", importacionController.listarPlantillas);

module.exports = router;
