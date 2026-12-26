const { Op } = require("sequelize");
const jwt = require("jsonwebtoken");
const sequelize = require("../config/database");
const {
  Venta,
  DetalleVenta,
  Producto,
  StockMovimiento,
  Caja,
  Promocion,
  Usuario
} = require("../models");

const JWT_SECRET = process.env.JWT_SECRET || "super_secret_jwt_key_saas_forrajerias_2026_xyz!";

const {crear:crearVenta,anular:anularVenta}=require('./ventaComercialController');

const listarVentas = async (req, res) => {
  try {
    const { desde, hasta, medioPago, estado, usuarioId } = req.query;
    const where = { forrajeriaId: req.forrajeriaId };

    if (medioPago) where.medioPago = medioPago;
    if (estado) where.estado = estado;
    if (usuarioId) where.usuarioId = usuarioId;
    // El vendedor solo ve sus propias ventas, aunque pida las de otro usuario.
    if (req.usuario.rol === "vendedor") where.usuarioId = req.usuario.id;

    // Paginación opcional; sin "pagina" se conserva la respuesta anterior (últimas 100).
    const pagina = Number.parseInt(req.query.pagina, 10);
    const porPagina = Math.min(Math.max(Number.parseInt(req.query.porPagina, 10) || 20, 1), 100);
    const paginado = Number.isInteger(pagina) && pagina > 0;

    if (desde || hasta) {
      where.createdAt = {};
      if (desde) where.createdAt[Op.gte] = new Date(desde);
      if (hasta) where.createdAt[Op.lte] = new Date(hasta);
    }

    const ventas = await Venta.findAll({
      where,
      include: [
        { model: Usuario, as: "vendedor", attributes: ["id", "nombre", "usuario"] },
        { model: DetalleVenta, as: "detalles" }
      ],
      order: [["createdAt", "DESC"]],
      limit: paginado ? porPagina : 100,
      ...(paginado ? { offset: (pagina - 1) * porPagina } : {})
    });

    const totalRegistros = paginado ? await Venta.count({ where }) : null;

    // Nombre de quien anuló (dueño o vendedor), para que el dueño lo vea en el historial.
    const idsAnulacion = [...new Set(ventas.map(v => v.anuladaPorUsuarioId).filter(Boolean))];
    const anuladores = idsAnulacion.length
      ? (await Usuario.findAll({ where: { forrajeriaId: req.forrajeriaId }, attributes: ["id", "nombre"] }))
          .filter(u => idsAnulacion.includes(u.id))
      : [];

    // Ocultar totalCosto y ganancia a vendedores
    const filtradas = ventas.map((v) => {
      const json = v.toJSON();
      json.anuladoPor = anuladores.find(u => u.id === json.anuladaPorUsuarioId)?.nombre || null;
      if (req.usuario.rol === "vendedor") {
        delete json.totalCosto;
        delete json.ganancia;
        if (json.detalles) {
          json.detalles.forEach((d) => {
            delete d.costoUnitario;
            delete d.totalCosto;
            delete d.ganancia;
          });
        }
      }
      return json;
    });

    return res.json({
      ok: true,
      total: filtradas.length,
      ventas: filtradas,
      ...(paginado
        ? { pagina, porPagina, totalRegistros, paginas: Math.max(1, Math.ceil(totalRegistros / porPagina)) }
        : {})
    });
  } catch (error) {
    console.error("Error al listar ventas:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al listar ventas." });
  }
};

const sincronizarVentasOffline = async (req, res) => {
  try {
    const { tokenOffline, ventas = [] } = req.body;

    if (!tokenOffline) {
      return res.status(401).json({ ok: false, mensaje: "Token de autorización offline requerido." });
    }

    // Validar token offline del servidor
    let decoded;
    try {
      decoded = jwt.verify(tokenOffline, JWT_SECRET, { ignoreExpiration: true, algorithms: ['HS256'] });
    } catch (errToken) {
      return res.status(401).json({
        ok: false,
        mensaje: "La autorización offline expiró o es inválida. No se pueden procesar operaciones fuera de vigencia."
      });
    }

    if (decoded.tipo !== 'OFFLINE_SALES_AUTHORIZATION' || decoded.usuarioId !== req.usuario.id || decoded.forrajeriaId !== req.forrajeriaId) {
      return res.status(403).json({ ok: false, mensaje: "La autorización no corresponde a esta forrajería." });
    }

    const resultadosSincronizacion = [];
    if (!Array.isArray(ventas) || ventas.length > 500) return res.status(400).json({ok:false,mensaje:'Lote offline inválido.'});

    for (const v of ventas) {
      try {
        const fecha = new Date(v.fechaOffline).getTime();
        if (!v.offlineUuid || !Number.isFinite(fecha) || fecha < new Date(decoded.emitidoEl).getTime() || fecha >= new Date(decoded.validoHasta).getTime()) throw new Error('Venta fuera de la autorización offline.');
        const reqMock = {
          forrajeriaId: req.forrajeriaId,
          usuario: req.usuario,
          body: v
        };

        // Procesar venta reutilizando lógica central y deduplicación por offlineUuid
        const existente = await Venta.findOne({
          where: { forrajeriaId: req.forrajeriaId, offlineUuid: v.offlineUuid }
        });

        let respuesta, codigo = 200;
        await crearVenta(reqMock, {
          status(code) { codigo = code; return this; },
          json(body) { respuesta = body; return this; }
        });
        if (codigo >= 400 || !respuesta?.ok) throw new Error(respuesta?.mensaje || 'No se pudo guardar la venta.');
        resultadosSincronizacion.push({ offlineUuid: v.offlineUuid, status: existente ? 'ya_existia' : 'sincronizado', ventaId: respuesta.venta.id });
      } catch (errItem) {
        resultadosSincronizacion.push({
          offlineUuid: v.offlineUuid,
          status: "error",
          mensaje: errItem.message
        });
      }
    }

    return res.json({
      ok: true,
      mensaje: "Proceso de sincronización offline completado.",
      resultados: resultadosSincronizacion
    });
  } catch (error) {
    console.error("Error en sincronizarVentasOffline:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al sincronizar ventas offline." });
  }
};

module.exports = {
  crearVenta,
  anularVenta,
  listarVentas,
  sincronizarVentasOffline
};
