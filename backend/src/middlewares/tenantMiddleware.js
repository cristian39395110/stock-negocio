const tenantMiddleware = (req, res, next) => {
  if (!req.usuario) {
    return res.status(401).json({
      ok: false,
      mensaje: "No autenticado"
    });
  }

  // Superadmin SaaS
  if (req.usuario.rol === "superadmin") {
    const tenantHeader = req.headers["x-forrajeria-id"] || req.query.forrajeriaId || req.body?.forrajeriaId;
    if (tenantHeader) {
      req.forrajeriaId = parseInt(tenantHeader, 10);
    }
    return next();
  }

  // Dueño o Vendedor: SIEMPRE se toma estrictamente de la sesión autenticada
  const userTenantId = req.usuario.forrajeriaId;
  if (!userTenantId) {
    return res.status(403).json({
      ok: false,
      mensaje: "El usuario no pertenece a ninguna forrajería válida."
    });
  }

  // Protección contra intentos de inyección o suplantación en body o params
  if (req.params.forrajeriaId && parseInt(req.params.forrajeriaId, 10) !== userTenantId) {
    return res.status(403).json({
      ok: false,
      mensaje: "Violación de aislamiento: no tiene acceso a recursos de otra forrajería."
    });
  }

  if (req.body && req.body.forrajeriaId && parseInt(req.body.forrajeriaId, 10) !== userTenantId) {
    return res.status(403).json({
      ok: false,
      mensaje: "Violación de aislamiento: no puede modificar datos de otra forrajería."
    });
  }

  // Sobrescribimos req.forrajeriaId con el ID auténtico de la sesión
  req.forrajeriaId = userTenantId;
  next();
};

module.exports = tenantMiddleware;
