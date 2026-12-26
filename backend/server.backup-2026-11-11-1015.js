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

    app.listen(PORT, () => {
      console.log(`Servidor SaaS Forrajerías activo en: http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error("Error crítico al iniciar el servidor:", error);
    process.exit(1);
  }
};

iniciarServidor();
