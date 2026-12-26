const XLSX = require("xlsx");
const fs = require("fs");
const csv = require("csv-parser");

const obtenerHojasExcel = (rutaArchivo) => {
  const workbook = XLSX.readFile(rutaArchivo, { dense: true });
  return workbook.SheetNames;
};

const parsearExcel = (rutaArchivo, opciones = {}) => {
  const {
    hoja = 0,
    filaInicioEncabezados = 1, // 1-indexed
    filaInicioDatos = 2        // 1-indexed
  } = opciones;
  if (!Number.isInteger(Number(filaInicioEncabezados)) || Number(filaInicioEncabezados)<1 || !Number.isInteger(Number(filaInicioDatos)) || Number(filaInicioDatos)<=Number(filaInicioEncabezados)) throw new Error('La primera fila de productos debe estar después del encabezado.');

  const workbook = XLSX.readFile(rutaArchivo, { dense: false });
  const nombreHoja = typeof hoja === "number" ? workbook.SheetNames[hoja] : hoja;
  const worksheet = workbook.Sheets[nombreHoja];

  if (!worksheet) {
    throw new Error(`La hoja '${nombreHoja}' no existe en el archivo.`);
  }

  // Convertimos toda la hoja a matriz de filas (array de arrays)
  const matriz = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "" });

  if (!matriz || matriz.length === 0) {
    return { columnas: [], filas: [] };
  }

  const indiceEncabezados = Math.max(0, filaInicioEncabezados - 1);
  const filaHeaders = matriz[indiceEncabezados] || [];

  // Mapeamos encabezados limpiando espacios
  const usados=new Set();
  const columnas = filaHeaders.map((col, idx) => {
    const nombre = String(col).trim();
    let unico=nombre || `Columna_${idx + 1}`;
    if(usados.has(unico)) unico=`${unico}_${idx+1}`;
    usados.add(unico);return unico;
  });

  const indicePrimerDato = Math.max(0, filaInicioDatos - 1);
  const filas = [];

  for (let i = indicePrimerDato; i < matriz.length; i++) {
    const filaArr = matriz[i];
    if (!filaArr || filaArr.every((c) => String(c).trim() === "")) {
      continue; // Ignorar fila vacía
    }

    const filaObj = {};
    columnas.forEach((colNombre, colIdx) => {
      filaObj[colNombre] = filaArr[colIdx] !== undefined ? filaArr[colIdx] : "";
    });

    filas.push({
      _numeroFila: i + 1,
      ...filaObj
    });
  }

  return {
    hoja: nombreHoja,
    totalHojas: workbook.SheetNames,
    columnas,
    filas
  };
};

const parsearCSV = (rutaArchivo) => {
  return new Promise((resolve, reject) => {
    const filas = [];
    let columnas = [];
    let filaNumero = 1;

    const primeraLinea=fs.readFileSync(rutaArchivo,'utf8').split(/\r?\n/,1)[0];
    const separator=primeraLinea.includes(';') ? ';' : primeraLinea.includes('\t') ? '\t' : ',';
    const stream=fs.createReadStream(rutaArchivo);
    stream.on('error',reject).pipe(csv({separator,mapHeaders:({header})=>header.replace(/^\uFEFF/,'').trim()}))
      .on("headers", (headers) => {
        columnas = headers.map((h) => h.trim());
      })
      .on("data", (data) => {
        filaNumero++;
        filas.push({
          _numeroFila: filaNumero,
          ...data
        });
      })
      .on("end", () => {
        resolve({
          hoja: "CSV",
          totalHojas: ["CSV"],
          columnas,
          filas
        });
      })
      .on("error", (err) => reject(err));
  });
};

module.exports = {
  obtenerHojasExcel,
  parsearExcel,
  parsearCSV
};
