const { Promocion, Producto } = require("../models");
const { crearCombo, adjuntarItems } = require("../services/promocionComboService");

const listarPromociones = async (req, res) => {
  try {
    const promociones = await Promocion.findAll({
      where: { forrajeriaId: req.forrajeriaId },
      include: [{ model: Producto, as: "producto", attributes: ["id", "nombre", "codigo", "precioVenta"] }]
    });

    return res.json({ ok: true, promociones: await adjuntarItems(req.forrajeriaId, promociones) });
  } catch (error) {
    console.error("Error al listar promociones:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al listar promociones." });
  }
};

const crearPromocion = async (req, res) => {
  try {
    const { nombre, tipo = "porcentaje", productoId, categoria, cantidadMinima = 1, porcentajeDescuento = 0, precioFijo, presentacionId, medioPago } = req.body;
    // Combo de varios productos: validación y alta propias.
    if (tipo === "combo") {
      try {
        const combo = await crearCombo(req.forrajeriaId, req.body);
        return res.status(201).json({ ok: true, mensaje: "Combo creado.", promocion: combo });
      } catch (e) {
        return res.status(400).json({ ok: false, mensaje: e.message });
      }
    }
    if(!['porcentaje','cantidad_x_precio'].includes(tipo)||!Number.isFinite(Number(cantidadMinima))||Number(cantidadMinima)<=0||!Number.isFinite(Number(porcentajeDescuento))||Number(porcentajeDescuento)<0||Number(porcentajeDescuento)>100||(tipo==='cantidad_x_precio'&&(!Number.isFinite(Number(precioFijo))||Number(precioFijo)<0)))return res.status(400).json({ok:false,mensaje:'Regla de promoción inválida.'});
    if(medioPago&&!['efectivo','transferencia','debito','credito','mercado_pago'].includes(medioPago))return res.status(400).json({ok:false,mensaje:'Medio de pago inválido.'});
    if(presentacionId&&!await require('../models').PresentacionProducto.findOne({where:{id:presentacionId,forrajeriaId:req.forrajeriaId,...(productoId?{productoId}:{})}}))return res.status(400).json({ok:false,mensaje:'Presentación ajena.'});

    if (!nombre) {
      return res.status(400).json({ ok: false, mensaje: "El nombre de la promoción es obligatorio." });
    }
    if (productoId && !await Producto.findOne({where:{id:productoId,forrajeriaId:req.forrajeriaId}})) return res.status(400).json({ok:false,mensaje:'El producto no pertenece a esta forrajería.'});

    const nueva = await Promocion.create({
      forrajeriaId: req.forrajeriaId,
      presentacionId:presentacionId||null,medioPago:medioPago||null,
      productoId: productoId || null,
      categoria: categoria || null,
      nombre,
      tipo,
      cantidadMinima: Number(cantidadMinima || 1),
      porcentajeDescuento: Number(porcentajeDescuento || 0),
      precioFijo: precioFijo !== undefined && precioFijo !== '' ? Number(precioFijo) : null,
      activa: true
    });

    return res.status(201).json({ ok: true, mensaje: "Promoción creada.", promocion: nueva });
  } catch (error) {
    console.error("Error al crear promoción:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al crear promoción." });
  }
};

const cambiarEstadoPromocion = async (req, res) => {
  try {
    const { id } = req.params;
    const { activa } = req.body;

    const promo = await Promocion.findOne({
      where: { id, forrajeriaId: req.forrajeriaId }
    });

    if (!promo) {
      return res.status(404).json({ ok: false, mensaje: "Promoción no encontrada." });
    }

    promo.activa = Boolean(activa);
    await promo.save();

    return res.json({ ok: true, mensaje: "Estado de promoción actualizado.", promocion: promo });
  } catch (error) {
    console.error("Error al cambiar estado:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al actualizar promoción." });
  }
};

module.exports = {
  listarPromociones,
  crearPromocion,
  cambiarEstadoPromocion
};
