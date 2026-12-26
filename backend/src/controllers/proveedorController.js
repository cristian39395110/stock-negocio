const { Proveedor } = require("../models");
const { validarDatos, listarCodigosProveedor, agregarCodigoProveedor, quitarCodigoProveedor } = require('../services/proveedorService');

const listarProveedores = async (req, res) => {
  try {
    const proveedores = await Proveedor.findAll({
      where: { forrajeriaId: req.forrajeriaId, activo: true },
      order: [["nombre", "ASC"]]
    });

    return res.json({ ok: true, proveedores });
  } catch (error) {
    console.error("Error al listar proveedores:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al listar proveedores." });
  }
};

const crearProveedor = async (req, res) => {
  try {
    let datos;
    try { datos = validarDatos(req.body); }
    catch (error) { return res.status(400).json({ok:false, mensaje:error.message}); }

    const prov = await Proveedor.create({
      forrajeriaId: req.forrajeriaId,
      ...datos,
      activo: true
    });

    return res.status(201).json({ ok: true, mensaje: "Proveedor creado.", proveedor: prov });
  } catch (error) {
    console.error("Error al crear proveedor:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al crear proveedor." });
  }
};

const actualizarProveedor = async (req,res) => {
  try {
    if (!/^[1-9]\d*$/.test(req.params.id)) return res.status(400).json({ok:false,mensaje:'Proveedor inválido.'});
    const prov = await Proveedor.findOne({where:{id:req.params.id,forrajeriaId:req.forrajeriaId,activo:true}});
    if (!prov) return res.status(404).json({ok:false,mensaje:'Proveedor no encontrado.'});
    let datos;
    try { datos=validarDatos(req.body,prov.toJSON()); }
    catch(e) { return res.status(400).json({ok:false,mensaje:e.message}); }
    await prov.update(datos);
    res.json({ok:true,mensaje:'Proveedor actualizado.',proveedor:prov});
  } catch(e) { res.status(500).json({ok:false,mensaje:'No se pudo actualizar el proveedor.'}); }
};

// Códigos de proveedor de un producto. Los errores de validación vuelven como 400 con su mensaje.
const responder = (accion, estado = 200) => async (req, res) => {
  try { res.status(estado).json({ ok: true, ...(await accion(req)) }); }
  catch (e) {
    if (e instanceof Error && !e.name?.startsWith('Sequelize')) return res.status(400).json({ ok: false, mensaje: e.message });
    console.error('Error en códigos de proveedor:', e);
    res.status(500).json({ ok: false, mensaje: 'No se pudieron guardar los códigos de proveedor.' });
  }
};
const listarCodigos = responder(async req => ({ codigos: await listarCodigosProveedor(req.forrajeriaId, req.query.productoId) }));
const agregarCodigo = responder(async req => { await agregarCodigoProveedor(req.forrajeriaId, req.usuario.id, req.body); return { mensaje: 'Código de proveedor agregado.', codigos: await listarCodigosProveedor(req.forrajeriaId, req.body.productoId) }; }, 201);
const quitarCodigo = responder(async req => { await quitarCodigoProveedor(req.forrajeriaId, req.params.id); return { mensaje: 'Código de proveedor quitado.' }; });

module.exports = {
  listarProveedores,
  crearProveedor,
  actualizarProveedor,
  listarCodigos,
  agregarCodigo,
  quitarCodigo
};
