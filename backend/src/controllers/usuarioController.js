const bcrypt = require("bcryptjs");
const { Usuario } = require("../models");

const listarUsuarios = async (req, res) => {
  try {
    const usuarios = await Usuario.findAll({
      where: { forrajeriaId: req.forrajeriaId },
      attributes: ["id", "nombre", "usuario", "email", "rol", "activo", "modoFacil", "ultimoAcceso", "createdAt"]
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
      modoFacil: req.body.modoFacil === true || req.body.modoFacil === "on",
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

// Modo fácil: cada uno puede cambiar el suyo; el dueño, el de cualquiera de su equipo.
const guardarModoFacil = async (req, res, where) => {
  try {
    if (typeof req.body.modoFacil !== "boolean") return res.status(400).json({ ok: false, mensaje: "Indicá si querés el modo fácil." });
    const user = await Usuario.findOne({ where });
    if (!user) return res.status(404).json({ ok: false, mensaje: "Usuario no encontrado." });
    await user.update({ modoFacil: req.body.modoFacil });
    return res.json({ ok: true, mensaje: `Modo fácil ${user.modoFacil ? "activado" : "desactivado"} para ${user.nombre}.`, usuario: { id: user.id, modoFacil: user.modoFacil } });
  } catch (error) {
    console.error("Error al cambiar el modo fácil:", error);
    return res.status(500).json({ ok: false, mensaje: "No se pudo cambiar el modo fácil." });
  }
};
const cambiarMiModoFacil = (req, res) => guardarModoFacil(req, res, { id: req.usuario.id });
const cambiarModoFacil = (req, res) => guardarModoFacil(req, res, { id: req.params.id, forrajeriaId: req.forrajeriaId });

module.exports = {
  cambiarMiModoFacil,
  cambiarModoFacil,
  listarUsuarios,
  crearVendedor,
  cambiarEstadoUsuario
};
