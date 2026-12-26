const bcrypt = require("bcryptjs");
const { Usuario } = require("../models");

const crearSuperadminInicial = async () => {
  try {
    const adminExistente = await Usuario.findOne({
      where: { rol: "superadmin" }
    });

    if (adminExistente) {
      return;
    }

    const password = process.env.SUPERADMIN_PASSWORD;
    if (!password || password.length < 12) throw new Error('Configurá SUPERADMIN_PASSWORD con al menos 12 caracteres para crear el administrador inicial.');
    const passwordHash = await bcrypt.hash(password, 12);

    await Usuario.create({
      forrajeriaId: null, // Superadmin SaaS no pertenece a una sola forrajería
      nombre: "Super Administrador SaaS",
      usuario: "superadmin",
      email: "superadmin@forrajerias-saas.com",
      passwordHash,
      rol: "superadmin",
      activo: true
    });

    console.log("--------------------------------------------------");
    console.log("Superadmin inicial creado exitosamente:");
    console.log("Usuario: superadmin");
    console.log("--------------------------------------------------");
  } catch (error) {
    console.error("Error al verificar/crear superadmin inicial:", error);
    throw error;
  }
};

module.exports = crearSuperadminInicial;
