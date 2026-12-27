const jwt = require("jsonwebtoken");
const { Usuario } = require("../models");
const { protegerRespuesta } = require("../services/costosVendedorService");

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

    // "Solo mirar": el superadmin entra a un negocio viendo lo mismo que el dueño, sin poder cambiar nada.
    // El acceso lo emite /superadmin/forrajerias/:id/mirar y deja de valer si el superadmin se desactiva.
    let soloMirar = null;
    if (decoded.modo === "mirar") {
      const admin = await Usuario.findByPk(decoded.adminId);
      if (!admin || !admin.activo || admin.rol !== "superadmin") {
        return res.status(401).json({ ok: false, mensaje: "El acceso de administrador ya no es válido." });
      }
      // Tampoco se emite el permiso para vender sin internet (lo usaría para cargar ventas después).
      const ruta = String(req.originalUrl || "").split("?")[0];
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method) || ruta === "/api/auth/licencia-offline") {
        return res.status(403).json({
          ok: false,
          codigo: "SOLO_MIRAR",
          mensaje: "Estás mirando este negocio como administrador: no se pueden hacer cambios."
        });
      }
      soloMirar = { adminId: admin.id, adminNombre: admin.nombre };
    }

    req.usuario = {
      id: usuario.id,
      nombre: usuario.nombre,
      usuario: usuario.usuario,
      rol: usuario.rol,
      forrajeriaId: usuario.forrajeriaId,
      soloMirar
    };
    // Costos, ganancias y valor del stock nunca salen del servidor hacia un vendedor.
    if (usuario.rol === "vendedor") protegerRespuesta(res);

    next();
  } catch (error) {
    return res.status(401).json({
      ok: false,
      mensaje: "Token inválido o expirado"
    });
  }
};

module.exports = autenticar;
