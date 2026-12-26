const fs = require("fs");
const pdfParse = require("pdf-parse");

/**
 * Servicio de extracción y análisis de archivos PDF con detección de escaneado / OCR.
 */
const parsearPDF = async (rutaArchivo) => {
  try {
    const dataBuffer = fs.readFileSync(rutaArchivo);
    let data;
    try {
      data = await pdfParse(dataBuffer);
    } catch (errPdfParse) {
      // Si el PDF es un scan puro o binario que pdf-parse no puede parsear como texto
      return {
        esEscaneado: true,
        requiereOcr: true,
        advertencia: "ADVERTENCIA: El archivo PDF parece contener imágenes escaneadas o no posee texto seleccionable estándar. Se requiere OCR (Reconocimiento Óptico de Caracteres). La lectura automática sin OCR es incierta y puede omitir filas.",
        totalPaginas: 1,
        columnas: [],
        filas: []
      };
    }

    const totalPaginas = data.numpages || 1;
    const textoCompleto = data.text || "";

  // Detección de PDF escaneado / imágenes:
  // Si el total de caracteres de texto extraíbles es extremadamente bajo en relación con el número de páginas
  const caracteresExtraidos = textoCompleto.replace(/\s+/g, "").length;
  const promedioCaracteresPorPagina = caracteresExtraidos / totalPaginas;

  const esEscaneadoOImagen = promedioCaracteresPorPagina < 30;

  if (esEscaneadoOImagen) {
    return {
      esEscaneado: true,
      requiereOcr: true,
      advertencia: "ADVERTENCIA: El archivo PDF parece contener imágenes escaneadas o no posee texto seleccionable estándar. Se requiere OCR (Reconocimiento Óptico de Caracteres). La lectura automática sin OCR es incierta y puede omitir filas.",
      totalPaginas,
      columnas: [],
      filas: []
    };
  }

  // Si tiene texto seleccionable estructurado, descomponer en líneas y procesar posibles tablas
  const lineas = textoCompleto
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // Intentar detectar columnas por separadores comunes (tabuladores, espacios múltiples, tuberías | o comas)
  const filasDetectadas = [];
  let columnas = ["CODIGO", "DESCRIPCION", "PRECIO"];

  for (let i = 0; i < lineas.length; i++) {
    const linea = lineas[i];

    // Ignorar encabezados típicos de página o números de página
    if (/^p[aá]gina \d+/i.test(linea) || /^fecha:/i.test(linea)) continue;

    // Estrategia de partición: espacios múltiples o tabs o delimitadores
    const partes = linea.split(/\s{2,}|\t|\|/).map((p) => p.trim()).filter((p) => p.length > 0);

    if (partes.length >= 2) {
      // Si la primera línea tiene palabras de encabezado, usarla como columnas
      if (i === 0 && partes.some((p) => /art|cod|desc|prec|costo/i.test(p))) {
        columnas = partes.map((p, idx) => p.toUpperCase() || `COL_${idx + 1}`);
        continue;
      }

      const filaObj = { _numeroFila: i + 1 };
      partes.forEach((val, idx) => {
        const colName = columnas[idx] || `COL_${idx + 1}`;
        filaObj[colName] = val;
      });
      filasDetectadas.push(filaObj);
    }
  }

    return {
      esEscaneado: false,
      requiereOcr: false,
      advertencia: null,
      totalPaginas,
      columnas,
      filas: filasDetectadas
    };
  } catch (error) {
    return {
      esEscaneado: true,
      requiereOcr: true,
      advertencia: "ADVERTENCIA: No se pudo interpretar el archivo PDF de forma directa. Requiere procesamiento OCR.",
      totalPaginas: 1,
      columnas: [],
      filas: []
    };
  }
};

module.exports = {
  parsearPDF
};
