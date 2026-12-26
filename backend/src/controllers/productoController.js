const { Op } = require("sequelize");
const { Producto, StockMovimiento, Proveedor, HistorialPrecio } = require("../models");
const sequelize = require("../config/database");

/**
 * Filtra los campos sensibles para el rol vendedor (ocultar costos y porcentajes de ganancia)
 */
const filtrarCamposPorRol = (producto, rol) => {
  const json = producto.toJSON ? producto.toJSON() : { ...producto };
  if (rol === "vendedor") {
    delete json.costo;
    delete json.porcentajeGanancia;
  }
  return json;
};

const listarProductos = async (req, res) => {
  try {
    const { busqueda, categoria, marca, proveedorId, bajoStock } = req.query;
    const where = {
      forrajeriaId: req.forrajeriaId,
      activo: true
    };

    if (busqueda) {
      where[Op.or] = [
        { nombre: { [Op.like]: `%${busqueda}%` } },
        { codigo: { [Op.like]: `%${busqueda}%` } },
        { marca: { [Op.like]: `%${busqueda}%` } }
      ];
    }

    if (categoria) where.categoria = categoria;
    if (marca) where.marca = marca;
    if (proveedorId) where.proveedorId = proveedorId;

    if (bajoStock === "true") {
      where[Op.and] = [
        sequelize.where(
          sequelize.col("stock"),
          "<=",
          sequelize.col("stockMinimo")
        )
      ];
    }

    const productos = await Producto.findAll({
      where,
      include: [{ model: Proveedor, as: "proveedor", attributes: ["id", "nombre"] }],
      order: [["nombre", "ASC"]]
    });

    const filtrados = productos.map((p) => filtrarCamposPorRol(p, req.usuario.rol));

    return res.json({
      ok: true,
      total: filtrados.length,
      productos: filtrados
    });
  } catch (error) {
    console.error("Error en listarProductos:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al obtener productos." });
  }
};

const obtenerProducto = async (req, res) => {
  try {
    const { id } = req.params;
    const producto = await Producto.findOne({
      where: { id, forrajeriaId: req.forrajeriaId }
    });

    if (!producto) {
      return res.status(404).json({ ok: false, mensaje: "Producto no encontrado." });
    }

    return res.json({
      ok: true,
      producto: filtrarCamposPorRol(producto, req.usuario.rol)
    });
  } catch (error) {
    console.error("Error en obtenerProducto:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al buscar producto." });
  }
};

const crearProducto = async (req, res) => {
  try {
    const {
      codigo,
      nombre,
      marca,
      categoria,
      proveedorId,
      unidadVenta,
      costo,
      porcentajeGanancia,
      modoCalculoPrecio,
      precioVenta,
      stock,
      stockMinimo,
      permiteDecimal,
      descripcion
    } = req.body;

    if (!nombre) {
      return res.status(400).json({ ok: false, mensaje: "El nombre del producto es obligatorio." });
    }
    if (proveedorId && !await Proveedor.findOne({where:{id:proveedorId,forrajeriaId:req.forrajeriaId}})) return res.status(400).json({ok:false,mensaje:'Proveedor ajeno o inexistente.'});
    if ([costo,precioVenta,stock,stockMinimo].some(n => n !== undefined && (!Number.isFinite(Number(n)) || Number(n) < 0))) return res.status(400).json({ok:false,mensaje:'Los importes y existencias deben ser números positivos o cero.'});

    // Verificar unicidad de código DENTRO de la misma forrajería
    if (codigo && String(codigo).trim() !== "") {
      const codigoExistente = await Producto.findOne({
        where: {
          forrajeriaId: req.forrajeriaId,
          codigo: String(codigo).trim(),
          activo: true
        }
      });

      if (codigoExistente) {
        return res.status(400).json({
          ok: false,
          mensaje: `El código '${codigo}' ya está asignado a otro producto en su forrajería (${codigoExistente.nombre}).`
        });
      }
    }

    const nuevoProducto = await Producto.create({
      forrajeriaId: req.forrajeriaId,
      codigo: codigo ? String(codigo).trim() : null,
      nombre: String(nombre).trim(),
      marca: marca ? String(marca).trim() : "",
      categoria: categoria ? String(categoria).trim() : "General",
      proveedorId: proveedorId || null,
      unidadVenta: unidadVenta || "unidad",
      costo: Number(costo || 0),
      porcentajeGanancia: Number(porcentajeGanancia || 30),
      modoCalculoPrecio: modoCalculoPrecio || "recargo",
      precioVenta: Number(precioVenta || 0),
      stock: Number(stock || 0),
      stockMinimo: Number(stockMinimo || 0),
      permiteDecimal: Boolean(permiteDecimal),
      descripcion,
      activo: true
    });

    // Registrar movimiento de stock inicial si es > 0
    if (Number(stock) > 0) {
      await StockMovimiento.create({
        forrajeriaId: req.forrajeriaId,
        productoId: nuevoProducto.id,
        usuarioId: req.usuario.id,
        tipo: "ingreso",
        cantidad: Number(stock),
        stockAnterior: 0,
        stockNuevo: Number(stock),
        motivo: "Carga inicial de stock"
      });
    }

    // Registrar historial de precio inicial
    await HistorialPrecio.create({
      forrajeriaId: req.forrajeriaId,
      productoId: nuevoProducto.id,
      usuarioId: req.usuario.id,
      tipoCambio: "ambos",
      costoAnterior: 0,
      costoNuevo: nuevoProducto.costo,
      precioVentaAnterior: 0,
      precioVentaNuevo: nuevoProducto.precioVenta,
      motivo: "Alta inicial de producto"
    });

    return res.status(201).json({
      ok: true,
      mensaje: "Producto creado con éxito.",
      producto: filtrarCamposPorRol(nuevoProducto, req.usuario.rol)
    });
  } catch (error) {
    console.error("Error al crear producto:", error);
    return res.status(500).json({ ok: false, mensaje: "Error interno al crear producto." });
  }
};

const actualizarProducto = async (req, res) => {
  try {
    if (req.body.proveedorId && !await Proveedor.findOne({where:{id:req.body.proveedorId,forrajeriaId:req.forrajeriaId}})) return res.status(400).json({ok:false,mensaje:'Proveedor ajeno o inexistente.'});
    if (['costo','precioVenta','stockMinimo'].some(k => req.body[k] !== undefined && (!Number.isFinite(Number(req.body[k])) || Number(req.body[k]) < 0))) return res.status(400).json({ok:false,mensaje:'Importes inválidos.'});
    const { id } = req.params;
    const {
      codigo,
      nombre,
      marca,
      categoria,
      proveedorId,
      unidadVenta,
      costo,
      porcentajeGanancia,
      modoCalculoPrecio,
      precioVenta,
      stockMinimo,
      permiteDecimal,
      descripcion
    } = req.body;

    const producto = await Producto.findOne({
      where: { id, forrajeriaId: req.forrajeriaId }
    });

    if (!producto) {
      return res.status(404).json({ ok: false, mensaje: "Producto no encontrado en esta forrajería." });
    }

    // Si cambió el código, comprobar que no colisione con otro producto de la misma forrajería
    if (codigo && String(codigo).trim() !== String(producto.codigo || "").trim()) {
      const repetido = await Producto.findOne({
        where: {
          forrajeriaId: req.forrajeriaId,
          codigo: String(codigo).trim(),
          id: { [Op.ne]: id },
          activo: true
        }
      });

      if (repetido) {
        return res.status(400).json({
          ok: false,
          mensaje: `El código '${codigo}' ya está asignado a otro producto en su forrajería (${repetido.nombre}).`
        });
      }
    }

    const costoAnterior = Number(producto.costo);
    const precioVentaAnterior = Number(producto.precioVenta);

    producto.codigo = codigo !== undefined ? String(codigo).trim() : producto.codigo;
    producto.nombre = nombre !== undefined ? String(nombre).trim() : producto.nombre;
    producto.marca = marca !== undefined ? String(marca).trim() : producto.marca;
    producto.categoria = categoria !== undefined ? String(categoria).trim() : producto.categoria;
    producto.proveedorId = proveedorId !== undefined ? proveedorId : producto.proveedorId;
    producto.unidadVenta = unidadVenta !== undefined ? unidadVenta : producto.unidadVenta;
    producto.costo = costo !== undefined ? Number(costo) : producto.costo;
    producto.porcentajeGanancia = porcentajeGanancia !== undefined ? Number(porcentajeGanancia) : producto.porcentajeGanancia;
    producto.modoCalculoPrecio = modoCalculoPrecio !== undefined ? modoCalculoPrecio : producto.modoCalculoPrecio;
    producto.precioVenta = precioVenta !== undefined ? Number(precioVenta) : producto.precioVenta;
    producto.stockMinimo = stockMinimo !== undefined ? Number(stockMinimo) : producto.stockMinimo;
    producto.permiteDecimal = permiteDecimal !== undefined ? Boolean(permiteDecimal) : producto.permiteDecimal;
    producto.descripcion = descripcion !== undefined ? descripcion : producto.descripcion;

    await producto.save();

    // Si varió el costo o el precio de venta, auditar en HistorialPrecio
    if (costoAnterior !== Number(producto.costo) || precioVentaAnterior !== Number(producto.precioVenta)) {
      await HistorialPrecio.create({
        forrajeriaId: req.forrajeriaId,
        productoId: producto.id,
        usuarioId: req.usuario.id,
        tipoCambio:
          costoAnterior !== Number(producto.costo) && precioVentaAnterior !== Number(producto.precioVenta)
            ? "ambos"
            : costoAnterior !== Number(producto.costo)
            ? "costo"
            : "precio_venta",
        costoAnterior,
        costoNuevo: producto.costo,
        precioVentaAnterior,
        precioVentaNuevo: producto.precioVenta,
        motivo: "Edición manual de producto"
      });
    }

    return res.json({
      ok: true,
      mensaje: "Producto actualizado correctamente.",
      producto: filtrarCamposPorRol(producto, req.usuario.rol)
    });
  } catch (error) {
    console.error("Error al actualizar producto:", error);
    return res.status(500).json({ ok: false, mensaje: "Error interno al actualizar producto." });
  }
};

const ajustarStock = async (req, res) => {
  try {
    const { id } = req.params;
    const { cantidad, tipo = "ajuste", motivo } = req.body;

    const producto = await Producto.findOne({
      where: { id, forrajeriaId: req.forrajeriaId }
    });

    if (!producto) {
      return res.status(404).json({ ok: false, mensaje: "Producto no encontrado." });
    }

    const cantNum = Number(cantidad);
    if (!['ajuste', 'ingreso', 'egreso'].includes(tipo) || !Number.isFinite(cantNum) || cantNum < 0 || (tipo !== 'ajuste' && cantNum === 0)) {
      return res.status(400).json({ ok: false, mensaje: "Cantidad inválida." });
    }

    const stockAnt = Number(producto.stock);
    let stockNuevo = stockAnt;

    if (tipo === "ingreso") {
      stockNuevo = stockAnt + cantNum;
    } else if (tipo === "egreso") {
      if (stockAnt < cantNum) {
        return res.status(400).json({ ok: false, mensaje: `Stock insuficiente. Stock actual: ${stockAnt}` });
      }
      stockNuevo = stockAnt - cantNum;
    } else {
      // Ajuste directo
      stockNuevo = cantNum;
    }

    producto.stock = stockNuevo;
    await producto.save();

    await StockMovimiento.create({
      forrajeriaId: req.forrajeriaId,
      productoId: producto.id,
      usuarioId: req.usuario.id,
      tipo,
      cantidad: cantNum,
      stockAnterior: stockAnt,
      stockNuevo,
      motivo: motivo || `Ajuste manual de stock por ${req.usuario.nombre}`
    });

    return res.json({
      ok: true,
      mensaje: "Stock actualizado correctamente.",
      stockAnterior: stockAnt,
      stockNuevo
    });
  } catch (error) {
    console.error("Error en ajustarStock:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al ajustar stock." });
  }
};

const eliminarProducto = async (req, res) => {
  try {
    const { id } = req.params;
    const producto = await Producto.findOne({
      where: { id, forrajeriaId: req.forrajeriaId }
    });

    if (!producto) {
      return res.status(404).json({ ok: false, mensaje: "Producto no encontrado." });
    }

    producto.activo = false;
    await producto.save();

    return res.json({
      ok: true,
      mensaje: "Producto desactivado correctamente."
    });
  } catch (error) {
    console.error("Error en eliminarProducto:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al desactivar producto." });
  }
};

module.exports = {
  listarProductos,
  obtenerProducto,
  crearProducto,
  actualizarProducto,
  ajustarStock,
  eliminarProducto
};
