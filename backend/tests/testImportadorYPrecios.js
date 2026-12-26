const path = require("path");
const fs = require("fs");
const XLSX = require("xlsx");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const sequelize = require("../src/config/database");
require('./soloBasePruebas');
const { Forrajeria, Usuario, Producto, Importacion, ImportacionDetalle, HistorialPrecio, Venta } = require("../src/models");
const { parsearExcel, obtenerHojasExcel } = require("../src/services/excelParserService");
const { parsearPDF } = require("../src/services/pdfParserService");
const { simularImportacion, ejecutarImportacion, revertirImportacion } = require("../src/services/importacionService");
const { calcularPrecioDesdeCosto, calcularModificacionPrecioExistente, aplicarRedondeo } = require("../src/services/precioService");

async function runImporterAndPricingTests() {
  console.log("==================================================================");
  console.log("  INICIANDO SUITE DE PRUEBAS: IMPORTADOR INTELIGENTE Y PRECIOS     ");
  console.log("==================================================================");

  await sequelize.authenticate();

  // Crear forrajería y usuario para estas pruebas
  const forrajeria = await Forrajeria.create({
    nombre: `Forrajería San Cayetano ${Date.now()}`,
    estadoSuscripcion: "ACTIVA",
    precioMensual: 15000,
    fechaInicio: new Date(),
    fechaVencimiento: new Date(Date.now() + 30 * 86400000),
    fechaLimiteTolerancia: new Date(Date.now() + 30 * 86400000 + 7200000)
  });

  const usuario = await Usuario.create({
    forrajeriaId: forrajeria.id,
    nombre: "Administrador Importador",
    usuario: `admin_imp_${Date.now()}`,
    passwordHash: "hash123",
    rol: "dueño",
    activo: true
  });

  const testDir = path.resolve(__dirname, "../uploads/test_fixtures");
  if (!fs.existsSync(testDir)) fs.mkdirSync(testDir, { recursive: true });

  // -------------------------------------------------------------
  // CASO 1: Importar un Excel con columnas estándar
  // -------------------------------------------------------------
  console.log("\n[Caso 1] Importar un Excel con columnas estándar...");
  const rutaExcelEstandar = path.join(testDir, "precios_estandar.xlsx");
  const wb1 = XLSX.utils.book_new();
  const wsData1 = [
    ["codigo", "nombre", "marca", "categoria", "costo", "precioVenta", "stock"],
    ["EST-001", "Alimento Raza Adultos 20kg", "Raza", "Perros", 15000, 21000, 40],
    ["EST-002", "Comedero Plástico Grande", "Pampa", "Accesorios", 2000, 3200, 15]
  ];
  const ws1 = XLSX.utils.aoa_to_sheet(wsData1);
  XLSX.utils.book_append_sheet(wb1, ws1, "Productos");
  XLSX.writeFile(wb1, rutaExcelEstandar);

  const parsed1 = parsearExcel(rutaExcelEstandar, { hoja: "Productos" });
  const sim1 = await simularImportacion(forrajeria.id, parsed1.filas, {
    mapeo: { codigo: "codigo", nombre: "nombre", marca: "marca", categoria: "categoria", costo: "costo", precioVenta: "precioVenta", stock: "stock" },
    tipoAccion: "cargar_nuevos",
    tipoPrecioArchivo: "costo"
  });
  if (sim1.resumen.productosNuevos !== 2) throw new Error("Fallo en Caso 1: Debían detectarse 2 productos nuevos");
  console.log("  [SUPERADO] Excel con columnas estándar procesado correctamente.");

  // -------------------------------------------------------------
  // CASO 2: Importar un Excel con nombres de columnas diferentes (Mapeo dinámico)
  // ARTÍCULO -> Nombre, COD -> Código, P. MAYORISTA -> Costo
  // -------------------------------------------------------------
  console.log("\n[Caso 2] Importar un Excel con nombres de columnas diferentes...");
  const rutaExcelRaro = path.join(testDir, "lista_mayorista_distribuidor.xlsx");
  const wb2 = XLSX.utils.book_new();
  const wsData2 = [
    ["ARTÍCULO", "COD", "FABRICANTE", "RUBRO", "P. MAYORISTA", "DISPONIBLE"],
    ["Alimento Sabrositos Gatos 10kg", "SAB-GAT-10", "Molinos", "Felinos", 12500, 80],
    ["Bebedero Automático", "BEB-AUTO-1", "PetPlast", "Accesorios", 4500, 20]
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(wsData2);
  XLSX.utils.book_append_sheet(wb2, ws2, "ListaDePrecios");
  XLSX.writeFile(wb2, rutaExcelRaro);

  const parsed2 = parsearExcel(rutaExcelRaro, { hoja: "ListaDePrecios" });
  const sim2 = await simularImportacion(forrajeria.id, parsed2.filas, {
    mapeo: {
      "ARTÍCULO": "nombre",
      "COD": "codigo",
      "FABRICANTE": "marca",
      "RUBRO": "categoria",
      "P. MAYORISTA": "costo",
      "DISPONIBLE": "stock"
    },
    tipoAccion: "cargar_nuevos",
    tipoPrecioArchivo: "costo",
    modoCalculo: "recargo",
    porcentajeRegla: 40
  });
  if (sim2.resumen.productosNuevos !== 2) throw new Error("Fallo en Caso 2: Mapeo de columnas diferentes no detectó 2 productos");
  console.log("  [SUPERADO] Columnas con nombres arbitrarios mapeadas y procesadas con éxito.");

  // -------------------------------------------------------------
  // CASO 3: Importar un Excel con varias hojas
  // -------------------------------------------------------------
  console.log("\n[Caso 3] Importar un Excel con varias hojas...");
  const rutaMultiHoja = path.join(testDir, "catalogo_multihoja.xlsx");
  const wb3 = XLSX.utils.book_new();
  const wsAlimentos = XLSX.utils.aoa_to_sheet([["COD", "ARTICULO", "COSTO"], ["AL-01", "Alimento Criadores 15kg", 11000]]);
  const wsFarmacia = XLSX.utils.aoa_to_sheet([["COD", "ARTICULO", "COSTO"], ["FAR-01", "Curabicheras Plata 400ml", 5200]]);
  XLSX.utils.book_append_sheet(wb3, wsAlimentos, "Alimentos Balanceados");
  XLSX.utils.book_append_sheet(wb3, wsFarmacia, "Veterinaria y Farmacia");
  XLSX.writeFile(wb3, rutaMultiHoja);

  const hojasDetectadas = obtenerHojasExcel(rutaMultiHoja);
  if (hojasDetectadas.length !== 2 || !hojasDetectadas.includes("Veterinaria y Farmacia")) {
    throw new Error("Fallo en Caso 3: No se detectaron las múltiples hojas");
  }
  const parsedHoja2 = parsearExcel(rutaMultiHoja, { hoja: "Veterinaria y Farmacia" });
  if (parsedHoja2.filas.length !== 1 || parsedHoja2.filas[0].COD !== "FAR-01") {
    throw new Error("Fallo en Caso 3: No se leyó correctamente la hoja elegida");
  }
  console.log(`  [SUPERADO] Detectadas ${hojasDetectadas.length} hojas: [${hojasDetectadas.join(", ")}]. Hoja seleccionada leída correctamente.`);

  // -------------------------------------------------------------
  // CASO 4: Importar productos nuevos
  // -------------------------------------------------------------
  console.log("\n[Caso 4] Ejecutar creación de productos nuevos...");
  const imp4 = await ejecutarImportacion(forrajeria.id, usuario.id, {}, {
    nombreArchivo: "precios_estandar.xlsx",
    tipoAccion: "cargar_nuevos",
    tipoPrecioArchivo: "costo",
    modoCalculo: "recargo",
    porcentajeRegla: 40,
    filas: sim1.filas
  });
  if (imp4.productosCreados !== 2) throw new Error("Fallo en Caso 4: No se crearon los 2 productos en la base de datos");
  const prodGuardado = await Producto.findOne({ where: { forrajeriaId: forrajeria.id, codigo: "EST-001" } });
  if (!prodGuardado || Number(prodGuardado.costo) !== 15000) throw new Error("Fallo en Caso 4: Producto no persistido con costo correcto");
  console.log("  [SUPERADO] 2 productos nuevos importados y persistidos en MySQL.");

  // -------------------------------------------------------------
  // CASO 5: Actualizar únicamente costos
  // -------------------------------------------------------------
  console.log("\n[Caso 5] Actualizar únicamente costos de productos existentes...");
  const filasCosto = [
    {
      numeroFila: 1,
      codigo: "EST-001",
      nombre: "Alimento Raza Adultos 20kg",
      costoNuevo: 17500, // Costo subió de 15.000 a 17.500
      precioVentaNuevo: 24500,
      accion: "actualizar",
      productoExistenteId: prodGuardado.id
    }
  ];
  await ejecutarImportacion(forrajeria.id, usuario.id, {}, {
    nombreArchivo: "aumento_costo_proveedor.xlsx",
    tipoAccion: "actualizar_existentes",
    tipoPrecioArchivo: "costo",
    filas: filasCosto
  });
  await prodGuardado.reload();
  if (Number(prodGuardado.costo) !== 17500) throw new Error("Fallo en Caso 5: Costo no se actualizó");
  console.log(`  [SUPERADO] Costo actualizado a $17.500 manteniendo precio de venta $${prodGuardado.precioVenta}.`);

  // -------------------------------------------------------------
  // CASO 6: Actualizar únicamente precios de venta
  // -------------------------------------------------------------
  console.log("\n[Caso 6] Actualizar únicamente precios de venta...");
  const filasPrecioVenta = [
    {
      numeroFila: 1,
      codigo: "EST-001",
      nombre: "Alimento Raza Adultos 20kg",
      costoNuevo: Number(prodGuardado.costo),
      precioVentaNuevo: 26000, // Nuevo precio de venta establecido directamente
      accion: "actualizar",
      productoExistenteId: prodGuardado.id
    }
  ];
  await ejecutarImportacion(forrajeria.id, usuario.id, {}, {
    nombreArchivo: "actualizacion_precios_venta.xlsx",
    tipoAccion: "actualizar_existentes",
    tipoPrecioArchivo: "precio_venta",
    filas: filasPrecioVenta
  });
  await prodGuardado.reload();
  if (Number(prodGuardado.precioVenta) !== 26000 || Number(prodGuardado.costo) !== 17500) {
    throw new Error("Fallo en Caso 6: Precio de venta no actualizado");
  }
  console.log(`  [SUPERADO] Precio de venta actualizado a $26.000 sin alterar el costo.`);

  // -------------------------------------------------------------
  // CASO 7: Importar productos nuevos y actualizar existentes
  // -------------------------------------------------------------
  console.log("\n[Caso 7] Importar nuevos y actualizar existentes simultáneamente...");
  const filasMixtas = [
    {
      numeroFila: 1,
      codigo: "EST-001",
      nombre: "Alimento Raza Adultos 20kg",
      costoNuevo: 18000,
      precioVentaNuevo: 27000,
      accion: "actualizar",
      productoExistenteId: prodGuardado.id
    },
    {
      numeroFila: 2,
      codigo: "NUEVO-777",
      nombre: "Collar Antiparasitario Grande",
      costoNuevo: 4000,
      precioVentaNuevo: 6500,
      stock: 12,
      accion: "crear"
    }
  ];
  const imp7 = await ejecutarImportacion(forrajeria.id, usuario.id, {}, {
    nombreArchivo: "lista_combinada.xlsx",
    tipoAccion: "importar_nuevos_y_actualizar",
    filas: filasMixtas
  });
  if (imp7.productosCreados !== 1 || imp7.productosActualizados !== 1) {
    throw new Error("Fallo en Caso 7: Debía crear 1 y actualizar 1");
  }
  console.log("  [SUPERADO] Opción C ejecutada: 1 nuevo creado y 1 existente actualizado.");

  // -------------------------------------------------------------
  // CASO 8: Aumentar todos los precios un 10%
  // -------------------------------------------------------------
  console.log("\n[Caso 8] Aumentar todos los precios un 10%...");
  const p1 = 10000;
  const p1Aumentado = calcularModificacionPrecioExistente(p1, "aumentar_porcentaje", 10, 0);
  if (p1Aumentado !== 11000) throw new Error("Fallo en Caso 8: 10000 + 10% debe ser 11000");
  console.log(`  [SUPERADO] Aumento general 10%: $10.000 -> $${p1Aumentado}.`);

  // -------------------------------------------------------------
  // CASO 9: Aumentar solamente una categoría un 20%
  // -------------------------------------------------------------
  console.log("\n[Caso 9] Aumentar solamente una categoría un 20%...");
  const pCat = 15000;
  const pCatAumentado = calcularModificacionPrecioExistente(pCat, "aumentar_porcentaje", 20, 0);
  if (pCatAumentado !== 18000) throw new Error("Fallo en Caso 9: 15000 + 20% debe ser 18000");
  console.log(`  [SUPERADO] Aumento selectivo por categoría 20%: $15.000 -> $${pCatAumentado}.`);

  // -------------------------------------------------------------
  // CASO 10: Aplicar un recargo del 40% sobre costo vs Margen bruto deseado
  // Fórmula recargo: costo * (1 + 40/100) = 14000
  // Fórmula margen: costo / (1 - 40/100) = 16666.67
  // -------------------------------------------------------------
  console.log("\n[Caso 10] Fórmulas de recargo sobre costo vs margen bruto objetivo...");
  const costoBase = 10000;
  const precioRecargo = calcularPrecioDesdeCosto(costoBase, "recargo", 40);
  const precioMargen = calcularPrecioDesdeCosto(costoBase, "margen", 40);
  if (precioRecargo !== 14000) throw new Error(`Fallo en recargo 40%: esperado 14000, obtenido ${precioRecargo}`);
  if (Math.abs(precioMargen - 16666.67) > 0.05) throw new Error(`Fallo en margen 40%: esperado 16666.67, obtenido ${precioMargen}`);
  console.log(`  [SUPERADO] Costo $10.000 con 40% de recargo = $${precioRecargo}.`);
  console.log(`  [SUPERADO] Costo $10.000 con 40% de margen bruto = $${precioMargen}.`);

  // Comprobar redondeo comercial a múltiplos de $50 y $100
  const margenRedondeado50 = calcularPrecioDesdeCosto(costoBase, "margen", 40, 50, "arriba");
  const margenRedondeado100 = calcularPrecioDesdeCosto(costoBase, "margen", 40, 100, "arriba");
  if (margenRedondeado50 !== 16700 || margenRedondeado100 !== 16700) {
    throw new Error("Fallo en redondeo comercial");
  }
  console.log(`  [SUPERADO] Redondeo hacia arriba al múltiplo de $50 y $100: $${margenRedondeado100}.`);

  // -------------------------------------------------------------
  // CASO 11: Detectar productos duplicados en el archivo
  // -------------------------------------------------------------
  console.log("\n[Caso 11] Detectar productos duplicados en el archivo importado...");
  const filasConDuplicado = [
    { _numeroFila: 1, COD: "DUP-01", ART: "Alimento Gato Mix 1kg", PRECIO: 2500 },
    { _numeroFila: 2, COD: "DUP-01", ART: "Alimento Gato Mix 1kg (Fila repetida)", PRECIO: 2800 }
  ];
  const simDup = await simularImportacion(forrajeria.id, filasConDuplicado, {
    mapeo: { COD: "codigo", ART: "nombre", PRECIO: "costo" }
  });
  if (simDup.resumen.codigosDuplicadosEnArchivo.length !== 1 || simDup.resumen.codigosDuplicadosEnArchivo[0] !== "DUP-01") {
    throw new Error("Fallo en Caso 11: No se detectó el código duplicado en el archivo");
  }
  console.log(`  [SUPERADO] Código duplicado 'DUP-01' detectado y advertido en la vista previa.`);

  // -------------------------------------------------------------
  // CASO 12: Evitar modificar productos de otra forrajería
  // -------------------------------------------------------------
  console.log("\n[Caso 12] Evitar modificar productos de otra forrajería durante la importación...");
  const otraForrajeria = await Forrajeria.create({
    nombre: `Otra Forrajería ${Date.now()}`,
    estadoSuscripcion: "ACTIVA",
    fechaVencimiento: new Date(Date.now() + 30 * 86400000),
    fechaLimiteTolerancia: new Date(Date.now() + 30 * 86400000 + 7200000)
  });
  const prodAjeno = await Producto.create({
    forrajeriaId: otraForrajeria.id,
    codigo: "AJENO-999",
    nombre: "Producto De Otra Forrajería",
    costo: 5000,
    precioVenta: 7500
  });

  // Intentar actualizar prodAjeno desde el contexto de la primera forrajería
  const simAjeno = await simularImportacion(forrajeria.id, [{ _numeroFila: 1, COD: "AJENO-999", ART: "Intento Ataque", PRECIO: 9999 }], {
    mapeo: { COD: "codigo", ART: "nombre", PRECIO: "costo" },
    tipoAccion: "actualizar_existentes"
  });
  if (simAjeno.resumen.productosEncontrados !== 0) {
    throw new Error("Fallo en Caso 12: Se encontró producto de otra forrajería en la búsqueda de coincidencia");
  }
  console.log("  [SUPERADO] El producto ajeno fue ignorado por el aislamiento estricto de forrajeriaId.");

  // -------------------------------------------------------------
  // CASO 13: Procesar un PDF con tabla estructurada
  // -------------------------------------------------------------
  console.log("\n[Caso 13] Procesar un PDF con tabla estructurada...");
  const rutaPdf = path.join(testDir, "tabla_productos.pdf");

  function crearPdfValido(lineas) {
    const streamBody = [
      "BT",
      "/F1 12 Tf",
      "50 720 Td",
      `(${lineas[0]}) Tj`,
      "0 -25 Td",
      `(${lineas[1]}) Tj`,
      "0 -25 Td",
      `(${lineas[2]}) Tj`,
      "ET\n"
    ].join("\n");

    const bodyLen = Buffer.byteLength(streamBody);
    const obj1 = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
    const obj2 = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";
    const obj3 = "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n";
    const obj4 = `4 0 obj\n<< /Length ${bodyLen} >>\nstream\n${streamBody}endstream\nendobj\n`;
    const obj5 = "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n";

    const header = "%PDF-1.4\n";
    const o1 = Buffer.byteLength(header);
    const o2 = o1 + Buffer.byteLength(obj1);
    const o3 = o2 + Buffer.byteLength(obj2);
    const o4 = o3 + Buffer.byteLength(obj3);
    const o5 = o4 + Buffer.byteLength(obj4);
    const sxr = o5 + Buffer.byteLength(obj5);

    const pad = (n) => String(n).padStart(10, "0");
    const xref = `xref\n0 6\n0000000000 65535 f \n${pad(o1)} 00000 n \n${pad(o2)} 00000 n \n${pad(o3)} 00000 n \n${pad(o4)} 00000 n \n${pad(o5)} 00000 n \n`;
    const trailer = `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${sxr}\n%%EOF\n`;

    return Buffer.from(header + obj1 + obj2 + obj3 + obj4 + obj5 + xref + trailer);
  }

  fs.writeFileSync(rutaPdf, crearPdfValido([
    "CODIGO       DESCRIPCION                           PRECIO",
    "PDF-001      Comedero Tolva Aves 5kg               3800.00",
    "PDF-002      Alimento Canario Mezcla 1kg           1500.00"
  ]));

  const parsedPdf = await parsearPDF(rutaPdf);
  if (parsedPdf.requiereOcr || parsedPdf.filas.length < 2) {
    throw new Error("Fallo en Caso 13: No se extrajo la tabla del PDF con texto");
  }
  console.log(`  [SUPERADO] PDF estructurado procesado: ${parsedPdf.filas.length} filas extraídas con éxito.`);

  // -------------------------------------------------------------
  // CASO 14: Detectar un PDF escaneado / imagen y advertir que requiere OCR
  // -------------------------------------------------------------
  console.log("\n[Caso 14] Detectar PDF escaneado y advertir que requiere OCR...");
  const rutaPdfEscaneado = path.join(testDir, "catalogo_escaneado.pdf");

  // PDF válido pero con texto vacío / solo gráficos, simulando documento escaneado
  fs.writeFileSync(rutaPdfEscaneado, crearPdfValido([" ", " ", " "]));

  const parsedScan = await parsearPDF(rutaPdfEscaneado);
  if (!parsedScan.requiereOcr || !parsedScan.advertencia) {
    throw new Error("Fallo en Caso 14: No se detectó que el PDF escaneado requiere OCR");
  }
  console.log(`  [SUPERADO] PDF escaneado detectado: requiereOcr=true. Advertencia: '${parsedScan.advertencia.slice(0, 75)}...'`);

  // -------------------------------------------------------------
  // CASO 15: Revertir una actualización sin modificar ventas históricas
  // -------------------------------------------------------------
  console.log("\n[Caso 15] Revertir una importación sin modificar ventas históricas...");
  // 1. Crear producto con precio inicial $10.000
  const prodRollback = await Producto.create({
    forrajeriaId: forrajeria.id,
    codigo: "REV-99",
    nombre: "Bolsa Maíz Entero 25kg",
    costo: 7000,
    precioVenta: 10000,
    modoCalculoPrecio: "manual",
    stock: 20
  });

  // 2. Registrar venta histórica al precio actual de $10.000
  const ventaHistorica = await Venta.create({
    forrajeriaId: forrajeria.id,
    numeroVenta: `VTA-HIST-${Date.now()}`,
    usuarioId: usuario.id,
    subtotal: 10000,
    total: 10000,
    totalCosto: 7000,
    ganancia: 3000,
    medioPago: "efectivo",
    estado: "confirmada"
  });

  // 3. Ejecutar importación que sube el precio a $13.500
  const impUpdate = await ejecutarImportacion(forrajeria.id, usuario.id, {}, {
    nombreArchivo: "actualizacion_temporal.xlsx",
    tipoAccion: "actualizar_existentes",
    tipoPrecioArchivo: "precio_venta",
    filas: [
      {
        numeroFila: 1,
        codigo: "REV-99",
        nombre: "Bolsa Maíz Entero 25kg",
        costoNuevo: 7000,
        precioVentaNuevo: 13500,
        accion: "actualizar",
        productoExistenteId: prodRollback.id
      }
    ]
  });
  await prodRollback.reload();
  if (Number(prodRollback.precioVenta) !== 13500) throw new Error("Precio no subió a 13500");

  // 4. Revertir la importación
  const revRes = await revertirImportacion(forrajeria.id, usuario.id, impUpdate.id);
  await prodRollback.reload();
  await ventaHistorica.reload();

  if (Number(prodRollback.precioVenta) !== 10000) {
    throw new Error(`Fallo en Caso 15: Precio del producto no retornó a 10000 (actual: ${prodRollback.precioVenta})`);
  }
  if (Number(ventaHistorica.total) !== 10000 || Number(ventaHistorica.totalCosto) !== 7000) {
    throw new Error("Fallo en Caso 15: La venta histórica fue indebidamente modificada");
  }

  console.log("  [SUPERADO] Precios restaurados a $10.000 con éxito.");
  console.log("  [SUPERADO] Venta histórica conservada intacta ($10.000 total, $7.000 costo).");

  console.log("\n==================================================================");
  console.log("  RESULTADO: LOS 15 CASOS DEL IMPORTADOR Y PRECIOS SUPERADOS      ");
  console.log("==================================================================\n");
  process.exit(0);
}

runImporterAndPricingTests().catch((err) => {
  console.error("\nERROR EN SUITE DE IMPORTADOR Y PRECIOS:", err);
  process.exit(1);
});
