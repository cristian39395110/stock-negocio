const path = require("path");
const fs = require("fs");
const vistaPreviaService = require('../services/vistaPreviaService');
// sugerenciaConfirmada y omitida (casilla "Aplicar" destildada) las elige el dueño en la vista previa:
// no forman parte de lo firmado.
const filasFirmables = filas => filas.map(({ sugerenciaConfirmada, omitida, ...fila }) => fila);
const {
  Importacion,
  ImportacionDetalle,
  PlantillaImportacion,
  Proveedor,
  Usuario
} = require("../models");
const { obtenerHojasExcel, parsearExcel, parsearCSV } = require("../services/excelParserService");
const { parsearPDF } = require("../services/pdfParserService");
const {
  simularImportacion,
  ejecutarImportacion,
  revertirImportacion
} = require("../services/importacionService");

/**
 * 1. Subir archivo y analizar estructura inicial (hojas, columnas, muestra)
 */
const subirYAnalizarArchivo = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ ok: false, mensaje: "Debe seleccionar un archivo para importar." });
    }

    const rutaArchivo = req.file.path;
    const extension = path.extname(req.file.originalname).toLowerCase();
    const nombreOriginal = req.file.originalname;

    let hojas = [];
    let columnas = [];
    let filasMuestra = [];
    let esPDF = false;
    let requiereOcr = false;
    let advertenciaPDF = null;

    if (extension === ".xlsx" || extension === ".xls") {
      hojas = obtenerHojasExcel(rutaArchivo);
      // Analizar primera hoja por defecto
      const parseoInicial = parsearExcel(rutaArchivo, { hoja: 0 });
      columnas = parseoInicial.columnas;
      filasMuestra = parseoInicial.filas.slice(0, 10);
    } else if (extension === ".csv") {
      hojas = ["CSV"];
      const parseoCSV = await parsearCSV(rutaArchivo);
      columnas = parseoCSV.columnas;
      filasMuestra = parseoCSV.filas.slice(0, 10);
    } else if (extension === ".pdf") {
      esPDF = true;
      const parseoPDF = await parsearPDF(rutaArchivo);
      requiereOcr = parseoPDF.requiereOcr;
      advertenciaPDF = parseoPDF.advertencia;
      columnas = parseoPDF.columnas;
      filasMuestra = parseoPDF.filas.slice(0, 10);
    } else {
      fs.unlinkSync(rutaArchivo);
      return res.status(400).json({ ok: false, mensaje: "Formato de archivo no soportado. Suba Excel, CSV o PDF." });
    }

    return res.json({
      ok: true,
      archivo: {
        nombreOriginal,
        rutaTemporal: rutaArchivo,
        extension,
        hojas,
        esPDF,
        requiereOcr,
        advertenciaPDF
      },
      columnas,
      muestra: filasMuestra
    });
  } catch (error) {
    console.error("Error al analizar archivo:", error);
    return res.status(500).json({ ok: false, mensaje: `Error al procesar el archivo: ${error.message}` });
  }
};

/**
 * 2. Cambiar de hoja en un archivo Excel previamente subido
 */
const cambiarHojaExcel = async (req, res) => {
  try {
    const { rutaTemporal, hoja, filaInicioEncabezados = 1, filaInicioDatos = 2 } = req.body;

    if (!rutaTemporal || !fs.existsSync(rutaTemporal)) {
      return res.status(400).json({ ok: false, mensaje: "El archivo temporal ya no está disponible." });
    }

    const parseo = parsearExcel(rutaTemporal, {
      hoja,
      filaInicioEncabezados: parseInt(filaInicioEncabezados, 10),
      filaInicioDatos: parseInt(filaInicioDatos, 10)
    });

    return res.json({
      ok: true,
      hoja: parseo.hoja,
      columnas: parseo.columnas,
      muestra: parseo.filas.slice(0, 10)
    });
  } catch (error) {
    console.error("Error al cambiar de hoja:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al leer la hoja seleccionada." });
  }
};

/**
 * 3. Simular importación y obtener Vista Previa obligatoria con métricas y diferencias
 */
const generarVistaPrevia = async (req, res) => {
  try {
    const {
      rutaTemporal,
      formato = "excel",
      hoja = 0,
      filaInicioEncabezados = 1,
      filaInicioDatos = 2,
      mapeo = {},
      tipoAccion = "importar_nuevos_y_actualizar",
      tipoPrecioArchivo = "costo",
      modoCalculo = "recargo",
      porcentajeRegla = 40,
      redondeoTipo = "sin_redondeo",
      redondeoDireccion = "cercano",
      incluyeImpuestos = false
    } = req.body;

    if (!rutaTemporal || !fs.existsSync(rutaTemporal)) {
      return res.status(400).json({ ok: false, mensaje: "Archivo no encontrado. Por favor suba el archivo nuevamente." });
    }

    let todasLasFilas = [];

    if (formato === "pdf") {
      const pdfData = await parsearPDF(rutaTemporal);
      todasLasFilas = pdfData.filas;
    } else if (formato === "csv") {
      const csvData = await parsearCSV(rutaTemporal);
      todasLasFilas = csvData.filas;
    } else {
      const excelData = parsearExcel(rutaTemporal, {
        hoja,
        filaInicioEncabezados: parseInt(filaInicioEncabezados, 10),
        filaInicioDatos: parseInt(filaInicioDatos, 10)
      });
      todasLasFilas = excelData.filas;
    }

    const simulacion = await simularImportacion(req.forrajeriaId, todasLasFilas, {
      mapeo,
      tipoAccion,
      tipoPrecioArchivo,
      modoCalculo,
      porcentajeRegla,
      redondeoTipo,
      redondeoDireccion,
      incluyeImpuestos,
      actualizarSoloCostos: Boolean(req.body.actualizarSoloCostos),
      tipoComercial:req.body.tipoComercial,contenidoEnvase:req.body.contenidoEnvase,nombreEnvase:req.body.nombreEnvase,costosPorEnvase:req.body.costosPorEnvase,unidadBase:req.body.unidadBase
    });

    return res.json({
      ok: true,
      simulacion,
      tokenVistaPrevia: vistaPreviaService.emitir(req, 'importacion', filasFirmables(simulacion.filas))
    });
  } catch (error) {
    console.error("Error al generar vista previa:", error);
    return res.status(500).json({ ok: false, mensaje: `Error en vista previa: ${error.message}` });
  }
};

/**
 * 4. Confirmar y ejecutar la importación definitiva
 */
const confirmarImportacion = async (req, res) => {
  try {
    if (!Array.isArray(req.body.filas) || !vistaPreviaService.verificar(req, 'importacion', filasFirmables(req.body.filas), true)) return res.status(409).json({ ok: false, mensaje: 'La vista previa venció o sus filas cambiaron. Generala nuevamente.' });
    const {
      proveedorId,
      nombreArchivo,
      formato,
      tipoAccion,
      tipoPrecioArchivo,
      modoCalculo,
      porcentajeRegla,
      redondeoTipo,
      redondeoDireccion,
      filas = []
    } = req.body;

    if (!Array.isArray(filas) || filas.length === 0) {
      return res.status(400).json({ ok: false, mensaje: "No hay filas para importar." });
    }

    const resultado = await ejecutarImportacion(req.forrajeriaId, req.usuario.id, {}, {
      proveedorId,
      nombreArchivo,
      formato,
      tipoAccion,
      tipoPrecioArchivo,
      modoCalculo,
      porcentajeRegla,
      redondeoTipo,
      redondeoDireccion,
      filas
    });

    return res.json({
      ok: true,
      mensaje: `Importación procesada con éxito. Creados: ${resultado.productosCreados}, Actualizados: ${resultado.productosActualizados}.`,
      importacion: resultado
    });
  } catch (error) {
    console.error("Error al confirmar importación:", error);
    return res.status(500).json({ ok: false, mensaje: `Error al procesar la importación: ${error.message}` });
  }
};

/**
 * 5. Revertir una importación anterior
 */
const rollbackImportacion = async (req, res) => {
  try {
    const { id } = req.params;

    const resultado = await revertirImportacion(req.forrajeriaId, req.usuario.id, id);

    return res.json({
      ok: true,
      mensaje: `Importación #${id} revertida exitosamente. Precios restaurados en ${resultado.productosRevertidos} productos.`,
      resultado
    });
  } catch (error) {
    console.error("Error al revertir importación:", error);
    return res.status(400).json({ ok: false, mensaje: error.message || "Error al revertir la importación." });
  }
};

/**
 * 6. Historial de importaciones
 */
const listarHistorialImportaciones = async (req, res) => {
  try {
    const importaciones = await Importacion.findAll({
      where: { forrajeriaId: req.forrajeriaId },
      include: [
        { model: Usuario, as: "usuario", attributes: ["id", "nombre", "usuario"] },
        { model: Proveedor, as: "proveedor", attributes: ["id", "nombre"] }
      ],
      order: [["createdAt", "DESC"]]
    });

    return res.json({
      ok: true,
      importaciones
    });
  } catch (error) {
    console.error("Error al listar historial:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al listar importaciones." });
  }
};

/**
 * 7. Detalle de una importación específica
 */
const obtenerDetalleImportacion = async (req, res) => {
  try {
    const { id } = req.params;
    const importacion = await Importacion.findOne({
      where: { id, forrajeriaId: req.forrajeriaId },
      include: [
        { model: ImportacionDetalle, as: "detalles" },
        { model: Usuario, as: "usuario", attributes: ["id", "nombre"] },
        { model: Proveedor, as: "proveedor", attributes: ["id", "nombre"] }
      ]
    });

    if (!importacion) {
      return res.status(404).json({ ok: false, mensaje: "Importación no encontrada." });
    }

    return res.json({
      ok: true,
      importacion
    });
  } catch (error) {
    console.error("Error en obtenerDetalleImportacion:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al obtener detalle." });
  }
};

/**
 * 8. CRUD de Plantillas de Mapeo por Proveedor
 */
const guardarPlantilla = async (req, res) => {
  try {
    const {
      proveedorId,
      nombre,
      hojaExcel = "0",
      filaInicioEncabezados = 1,
      filaInicioDatos = 2,
      mapeoColumnas,
      incluyeImpuestos = false,
      tipoPrecioArchivo = "costo",
      modoCalculo = "recargo",
      porcentajeRegla = 40,
      redondeoTipo = "sin_redondeo",
      redondeoDireccion = "cercano",
      accionNoEncontrado = "crear"
    } = req.body;

    if (!nombre || !mapeoColumnas) {
      return res.status(400).json({ ok: false, mensaje: "Nombre de plantilla y mapeo de columnas requeridos." });
    }

    const plantilla = await PlantillaImportacion.create({
      forrajeriaId: req.forrajeriaId,
      proveedorId: proveedorId || null,
      nombre,
      hojaExcel: String(hojaExcel),
      filaInicioEncabezados,
      filaInicioDatos,
      mapeoColumnas,
      incluyeImpuestos,
      configuracionComercial:{tipoComercial:req.body.tipoComercial,contenidoEnvase:req.body.contenidoEnvase,nombreEnvase:req.body.nombreEnvase,costosPorEnvase:req.body.costosPorEnvase,unidadBase:req.body.unidadBase},
      tipoPrecioArchivo,
      modoCalculo,
      porcentajeRegla,
      redondeoTipo,
      redondeoDireccion,
      accionNoEncontrado
    });

    return res.status(201).json({
      ok: true,
      mensaje: "Plantilla de importación guardada.",
      plantilla
    });
  } catch (error) {
    console.error("Error al guardar plantilla:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al guardar plantilla." });
  }
};

const listarPlantillas = async (req, res) => {
  try {
    const plantillas = await PlantillaImportacion.findAll({
      where: { forrajeriaId: req.forrajeriaId }
    });

    return res.json({
      ok: true,
      plantillas
    });
  } catch (error) {
    console.error("Error al listar plantillas:", error);
    return res.status(500).json({ ok: false, mensaje: "Error al listar plantillas." });
  }
};

module.exports = {
  subirYAnalizarArchivo,
  cambiarHojaExcel,
  generarVistaPrevia,
  confirmarImportacion,
  rollbackImportacion,
  listarHistorialImportaciones,
  obtenerDetalleImportacion,
  guardarPlantilla,
  listarPlantillas
};
