
const pdfParse = require('pdf-parse');
const XLSX = require('xlsx');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const ejecutar = promisify(execFile);

const MAX_TEXTO = 120000;
const MAX_PAGINAS = 10;
const MAX_PIXELES_PAGINA = 4000000;
const MAX_BYTES_IMAGEN = 8 * 1024 * 1024;

async function convertirPDFaImagenes(archivo) {
  const MAX_PAGINAS = 10;
  const MAX_BYTES_IMAGEN = 8 * 1024 * 1024;

  const carpetaTemporal = await fs.mkdtemp(
    path.join(os.tmpdir(), 'remito-pdf-')
  );

  try {
    const rutaPDF = path.join(carpetaTemporal, 'documento.pdf');
    const prefijo = path.join(carpetaTemporal, 'pagina');

    await fs.writeFile(rutaPDF, archivo.buffer);

    try {
      await ejecutar('pdftoppm', [
        '-f', '1',
        '-l', String(MAX_PAGINAS + 1),
        '-scale-to', '2000',
        '-png',
        rutaPDF,
        prefijo
      ], {
        timeout: 60000,
        maxBuffer: 1024 * 1024
      });
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new Error(
          'Poppler no está instalado o pdftoppm no está disponible en PATH.'
        );
      }

      throw new Error(
        `No se pudo convertir el PDF: ${error.message}`
      );
    }

    const archivos = (await fs.readdir(carpetaTemporal))
      .filter(nombre => /^pagina-\d+\.png$/i.test(nombre))
      .sort((a, b) => {
        const numeroA = Number(a.match(/\d+(?=\.png$)/)[0]);
        const numeroB = Number(b.match(/\d+(?=\.png$)/)[0]);
        return numeroA - numeroB;
      });

    if (archivos.length === 0) {
      throw new Error('El PDF no generó ninguna imagen.');
    }

    if (archivos.length > MAX_PAGINAS) {
      throw new Error('El PDF debe contener como máximo 10 páginas.');
    }

    const imagenes = [];

    for (let i = 0; i < archivos.length; i++) {
      const buffer = await fs.readFile(
        path.join(carpetaTemporal, archivos[i])
      );

      if (buffer.length > MAX_BYTES_IMAGEN) {
        throw new Error(
          `La página ${i + 1} genera una imagen demasiado grande.`
        );
      }

      imagenes.push({
        originalname: `pagina-${i + 1}.png`,
        mimetype: 'image/png',
        buffer,
        size: buffer.length
      });
    }

    return imagenes;
  } finally {
    await fs.rm(carpetaTemporal, {
      recursive: true,
      force: true
    });
  }
}

function esPDF(archivo) {
  return archivo.mimetype === 'application/pdf';
}

function esExcel(archivo) {
  return [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel'
  ].includes(archivo.mimetype);
}

async function leerPDF(archivo) {
  const resultado = await pdfParse(archivo.buffer);

if (resultado.numpages > MAX_PAGINAS) {
  throw new Error(
    'El PDF tiene demasiadas páginas. ' +
    'Se permiten hasta 10 páginas por comprobante.'
  );
}

  const texto = String(resultado.text || '').trim();

  if (!texto) {
    throw new Error(
      'El PDF no contiene texto extraíble. ' +
      'Puede ser un documento escaneado; ' +
      'necesita lectura visual.'
    );
  }

  if (texto.length > MAX_TEXTO) {
    throw new Error('El PDF contiene demasiado texto.');
  }

  return {
    tipo: 'pdf',
    paginas: resultado.numpages,
    texto
  };
}

function leerExcel(archivo) {
  const libro = XLSX.read(archivo.buffer, {
    type: 'buffer',
    cellDates: false,
    cellFormula: false,
    cellHTML: false,
    cellStyles: false
  });

  if (libro.SheetNames.length > 6) {
  throw new Error(
    'El Excel tiene demasiadas hojas. ' +
    'Se permiten hasta 6 hojas por comprobante.'
  );
}

const partes = [];
  // Filas no vacías de cada hoja, para leer el Excel por bloques (remitoTextoIAService.analizarExcel).
  const hojasFilas = [];

  for (const nombre of libro.SheetNames) {
    const hoja = libro.Sheets[nombre];

    const filas = XLSX.utils.sheet_to_json(hoja, {
      header: 1,
      defval: '',
      raw: false
    });

    // Los mismos valores sin formato: un número queda número (599,906 y no el texto "599.906", que
    // se confundía con quinientos noventa y nueve mil). Se alinean fila por fila con las de texto.
    const crudas = XLSX.utils.sheet_to_json(hoja, { header: 1, defval: '', raw: true });
    const indices = filas.map((fila, i) => i).filter(i => filas[i].some(c => String(c).trim() !== ''));
    hojasFilas.push({
      nombre,
      filas: indices.map(i => filas[i].join(' | ')),
      // Celdas sueltas, para leer el Excel por columnas (excelColumnasService): números como números.
      celdas: indices.map(i => filas[i].map((c, j) => {
        const cruda = crudas[i]?.[j];
        return typeof cruda === 'number' && Number.isFinite(cruda) ? cruda : String(c).trim();
      }))
    });

    partes.push(
      `HOJA: ${nombre}\n` +
      filas.map(fila => fila.join(' | ')).join('\n')
    );
  }

  const texto = partes.join('\n\n').trim();

  if (!texto) {
    throw new Error('El archivo Excel está vacío.');
  }

  if (texto.length > MAX_TEXTO) {
    throw new Error('El Excel contiene demasiados datos.');
  }

  return {
    tipo: 'excel',
    hojas: libro.SheetNames.length,
    texto,
    hojasFilas
  };
}

async function leer(archivo) {
  if (esPDF(archivo)) {
    return leerPDF(archivo);
  }

  if (esExcel(archivo)) {
    return leerExcel(archivo);
  }

  throw new Error('Formato de documento no compatible.');
}

module.exports = {
  leer,
  leerPDF,
  leerExcel,
  esPDF,
  esExcel,
  convertirPDFaImagenes
};
