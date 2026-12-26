const jwt = require("jsonwebtoken");
const { Usuario } = require("../models");

const autenticar = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
      return res.status(401).json({
        ok: false,
        mensaje: "Token no proporcionado"
      });
    }

    const partes = authHeader.split(" ");
    if (partes.length !== 2 || partes[0] !== "Bearer") {
      return res.status(401).json({
        ok: false,
        mensaje: "Formato de token inválido"
      });
    }

    const token = partes[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET || "super_secret_jwt_key_saas_forrajerias_2026_xyz!");

    const usuario = await Usuario.findByPk(decoded.id);
    if (!usuario || !usuario.activo) {
      return res.status(401).json({
        ok: false,
        mensaje: "Usuario inexistente o inactivo"
      });
    }

    req.usuario = {
      id: usuario.id,
      nombre: usuario.nombre,
      usuario: usuario.usuario,
      rol: usuario.rol,
      forrajeriaId: usuario.forrajeriaId
    };

    next();
  } catch (error) {
    return res.status(401).json({
      ok: false,
      mensaje: "Token inválido o expirado"
    });
  }
};

module.exports = autenticar;
