const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Usuario, Forrajeria } = require("../models");
const { generarAutorizacionOffline } = require("../services/suscripcionService");

const JWT_SECRET = process.env.JWT_SECRET || "super_secret_jwt_key_saas_forrajerias_2026_xyz!";

const login = async (req, res) => {
  try {
    const { usuario, password } = req.body;

    if (!usuario || !password) {
      return res.status(400).json({
        ok: false,
        mensaje: "Usuario y contraseña requeridos."
      });
    }

    const user = await Usuario.findOne({
      where: { usuario: String(usuario).trim() },
      include: [{ model: Forrajeria, as: "forrajeria" }]
    });

    if (!user) {
      return res.status(401).json({
        ok: false,
        mensaje: "Credenciales inválidas."
      });
    }

    if (!user.activo) {
      return res.status(401).json({
        ok: false,
        mensaje: "Usuario desactivado. Contacte a su administrador."
      });
    }

    const match = await bcrypt.compare(password, user.passwordHash);
    if (!match) {
      return res.status(401).json({
        ok: false,
        mensaje: "Credenciales inválidas."
      });
    }

    // Actualizar último acceso
    user.ultimoAcceso = new Date();
    await user.save();

    const token = jwt.sign(
      {
        id: user.id,
        usuario: user.usuario,
        rol: user.rol,
        forrajeriaId: user.forrajeriaId
      },
      JWT_SECRET,
      { expiresIn: "12h" }
    );

    return res.json({
      ok: true,
      token,
      usuario: {
        id: user.id,
        nombre: user.nombre,
        usuario: user.usuario,
        rol: user.rol,
        modoFacil: !!user.modoFacil,
        forrajeriaId: user.forrajeriaId,
        forrajeria: user.forrajeria
          ? {
              id: user.forrajeria.id,
              nombre: user.forrajeria.nombre,
              rubro: user.forrajeria.rubro,
              vendeCarne: !!user.forrajeria.vendeCarne,
              estadoSuscripcion: user.forrajeria.estadoSuscripcion,
              fechaVencimiento: user.forrajeria.fechaVencimiento,
              fechaLimiteTolerancia: user.forrajeria.fechaLimiteTolerancia
            }
          : null
      }
    });
  } catch (error) {
    console.error("Error en login:", error);
    return res.status(500).json({
      ok: false,
      mensaje: "Error interno al iniciar sesión."
    });
  }
};

const me = async (req, res) => {
  try {
    const user = await Usuario.findByPk(req.usuario.id, {
      attributes: ["id", "nombre", "usuario", "email", "rol", "modoFacil", "forrajeriaId", "activo"],
      include: [{ model: Forrajeria, as: "forrajeria" }]
    });

    if (!user) {
      return res.status(404).json({ ok: false, mensaje: "Usuario no encontrado." });
    }

    return res.json({
      ok: true,
      usuario: user
    });
  } catch (error) {
    console.error("Error en auth/me:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al obtener perfil." });
  }
};

const obtenerLicenciaOffline = async (req, res) => {
  try {
    if (!req.forrajeriaId) {
      return res.status(400).json({ ok: false, mensaje: "No corresponde a una forrajería." });
    }

    const forrajeria = await Forrajeria.findByPk(req.forrajeriaId);
    const duracion = parseInt(process.env.OFFLINE_TOKEN_DURACION_HORAS || "48", 10);

    const autorizacion = generarAutorizacionOffline(forrajeria, req.usuario, duracion);

    return res.json({
      ok: true,
      autorizacion
    });
  } catch (error) {
    return res.status(400).json({
      ok: false,
      mensaje: error.message || "No se pudo generar la autorización offline."
    });
  }
};

module.exports = {
  login,
  me,
  obtenerLicenciaOffline
};
