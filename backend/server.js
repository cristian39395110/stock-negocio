require("dotenv").config();

const app = require("./src/app");
const sequelize = require("./src/config/database");
const crearSuperadminInicial = require("./src/services/crearSuperadminInicial");
const iniciarJobVencimientos = require("./src/jobs/verificarVencimientosJob");

const PORT = process.env.PORT || 3001;

const iniciarServidor = async () => {
  try {
    if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 || process.env.JWT_SECRET.startsWith('super_secret'))) throw new Error('JWT_SECRET seguro requerido para producción.');
    await sequelize.authenticate();
    console.log(`Base de datos (${sequelize.getDialect()}) conectada correctamente.`);

    if (process.env.DB_SYNC === 'true') {
      await sequelize.sync();
      console.log('Tablas faltantes creadas; no se alteran tablas existentes.');
    }

    await crearSuperadminInicial();
    iniciarJobVencimientos();

    // HOST=127.0.0.1 en el VPS: solo nginx (dentro del servidor) llega al backend.
    // Sin HOST (en la PC local) escucha como siempre, así el celular-escáner sigue conectando por la red.
    const HOST = process.env.HOST;
    const enEscucha = () => console.log(`Servidor SaaS Forrajerías activo en: http://${HOST || 'localhost'}:${PORT}`);
    if (HOST) app.listen(PORT, HOST, enEscucha);
    else app.listen(PORT, enEscucha);
  } catch (error) {
    console.error("Error crítico al iniciar el servidor:", error);
    process.exit(1);
  }
};

iniciarServidor();
