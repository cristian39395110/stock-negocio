const bcrypt = require("bcryptjs");
const { Usuario } = require("../models");

const listarUsuarios = async (req, res) => {
  try {
    const usuarios = await Usuario.findAll({
      where: { forrajeriaId: req.forrajeriaId },
      attributes: ["id", "nombre", "usuario", "email", "rol", "activo", "ultimoAcceso", "createdAt"]
    });

    return res.json({
      ok: true,
      usuarios
    });
  } catch (error) {
    console.error("Error en listarUsuarios:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al listar usuarios." });
  }
};

const crearVendedor = async (req, res) => {
  try {
    const { nombre, usuario, password, email } = req.body;

    if (!nombre || !usuario || !password) {
      return res.status(400).json({
        ok: false,
        mensaje: "Nombre, usuario y contraseña son obligatorios."
      });
    }

    const usuarioExistente = await Usuario.findOne({ where: { usuario: String(usuario).trim() } });
    if (usuarioExistente) {
      return res.status(400).json({
        ok: false,
        mensaje: "El nombre de usuario ya está registrado en el sistema."
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const nuevoVendedor = await Usuario.create({
      forrajeriaId: req.forrajeriaId, // Estrictamente asignado a la forrajería del dueño
      nombre: String(nombre).trim(),
      usuario: String(usuario).trim(),
      email: email ? String(email).trim() : null,
      passwordHash,
      rol: "vendedor",
      activo: true
    });

    return res.status(201).json({
      ok: true,
      mensaje: "Usuario vendedor creado exitosamente.",
      usuario: {
        id: nuevoVendedor.id,
        nombre: nuevoVendedor.nombre,
        usuario: nuevoVendedor.usuario,
        email: nuevoVendedor.email,
        rol: nuevoVendedor.rol,
        activo: nuevoVendedor.activo
      }
    });
  } catch (error) {
    console.error("Error al crear vendedor:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al crear vendedor." });
  }
};

const cambiarEstadoUsuario = async (req, res) => {
  try {
    const { id } = req.params;
    const { activo } = req.body;

    const user = await Usuario.findOne({
      where: { id, forrajeriaId: req.forrajeriaId }
    });

    if (!user) {
      return res.status(404).json({ ok: false, mensaje: "Usuario no encontrado en esta forrajería." });
    }

    user.activo = Boolean(activo);
    await user.save();

    return res.json({
      ok: true,
      mensaje: `Usuario ${user.activo ? "activado" : "desactivado"} correctamente.`,
      usuario: { id: user.id, activo: user.activo }
    });
  } catch (error) {
    console.error("Error en cambiarEstadoUsuario:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al actualizar usuario." });
  }
};

module.exports = {
  listarUsuarios,
  crearVendedor,
  cambiarEstadoUsuario
};
