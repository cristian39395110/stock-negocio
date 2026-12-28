const express = require("express");
const cors = require("cors");
const path = require("path");

const authRoutes = require("./routes/authRoutes");
const superadminRoutes = require("./routes/superadminRoutes");
const usuarioRoutes = require("./routes/usuarioRoutes");
const productoRoutes = require("./routes/productoRoutes");
const precioRoutes = require("./routes/precioRoutes");
const importacionRoutes = require("./routes/importacionRoutes");
const cajaRoutes = require("./routes/cajaRoutes");
const ventaRoutes = require("./routes/ventaRoutes");
const promocionRoutes = require("./routes/promocionRoutes");
const proveedorRoutes = require("./routes/proveedorRoutes");
const reporteRoutes = require("./routes/reporteRoutes");
const suscripcionRoutes = require("./routes/suscripcionRoutes");
const mercadoPagoWebhookRoutes = require("./routes/mercadoPagoWebhookRoutes");

const app = express();

app.use(cors({ origin: process.env.APP_URL || 'http://localhost:5173', credentials: true, exposedHeaders: ['X-SaaS-Aviso-Tolerancia','X-SaaS-Tolerancia-Fin'] }));
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// Servir subidas temporales si es necesario
// Los archivos de proveedores contienen costos y nunca se sirven públicamente.

app.get("/health", (req, res) => {
  res.json({
    ok: true,
    sistema: "Cuenta Clara",
    version: "1.0.0",
    fechaServidor: new Date().toISOString()
  });
});

// Fotos de productos (solo esta carpeta es pública; backend/uploads sigue privada).
app.use('/api/imagenes-productos', (req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); next(); },
  express.static(path.resolve(__dirname, '../imagenes-productos'), { index: false, dotfiles: 'ignore', maxAge: '30d', immutable: true }));

// Rutas de la API
app.use("/api/auth", authRoutes);
app.use("/api/superadmin", superadminRoutes);
app.use("/api/promotor", require("./routes/promotorRoutes"));
app.use("/api/usuarios", usuarioRoutes);
app.use("/api/autorizaciones", require("./routes/autorizacionRoutes"));
app.use("/api/productos", productoRoutes);
app.use('/api/remitos-ia',require('./routes/remitoIARoutes'));
app.use("/api/precios", precioRoutes);
app.use("/api/importaciones", importacionRoutes);
app.use("/api/cajas", cajaRoutes);
app.use("/api/ventas", ventaRoutes);
app.use("/api/promociones", promocionRoutes);
app.use("/api/proveedores", proveedorRoutes);
app.use("/api/reportes", reporteRoutes);
app.use("/api/suscripciones", suscripcionRoutes);
app.use("/api/mercadopago", mercadoPagoWebhookRoutes);
app.use('/api/escaner',require('./routes/escanerRoutes'));
app.use('/api/cobros-mp', require('./routes/cobrosMpRoutes'));
app.use('/api/carniceria', require('./routes/carniceriaRoutes'));
app.use('/api/fiados', require('./routes/cuentaClienteRoutes'));
app.use('/api/facturacion', require('./routes/facturacionRoutes'));
// Catálogo de referencia: datos de productos conocidos para completar solos los productos nuevos (sin precios).
app.use('/api/catalogo-referencia', require('./routes/catalogoReferenciaRoutes'));

const frontendDist = path.resolve(__dirname, '../../frontend/dist');
if (require('fs').existsSync(path.join(frontendDist, 'index.html'))) {
  app.use(express.static(frontendDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
    return res.sendFile(path.join(frontendDist, 'index.html'));
  });
}

// Manejo 404
app.use((req, res) => {
  res.status(404).json({
    ok: false,
    mensaje: `Ruta no encontrada: ${req.method} ${req.originalUrl}`
  });
});

// Manejo global de errores
app.use((err, req, res, next) => {
  console.error("Error no controlado:", err);
  res.status(500).json({
    ok: false,
    mensaje: err.message || "Error interno del servidor"
  });
});

module.exports = app;
