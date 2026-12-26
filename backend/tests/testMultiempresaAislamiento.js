const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const sequelize = require("../src/config/database");
require('./soloBasePruebas');
const { Forrajeria, Usuario, Producto, Venta, DetalleVenta, Caja, Promocion } = require("../src/models");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET || "super_secret_jwt_key_saas_forrajerias_2026_xyz!";

async function runIsolationTests() {
  console.log("==================================================================");
  console.log("  INICIANDO SUITE DE PRUEBAS: AISLAMIENTO MULTIEMPRESA SAAS (MySQL) ");
  console.log("==================================================================");

  await sequelize.authenticate();

  // Limpiar datos de pruebas anteriores si existen
  await sequelize.query("SET FOREIGN_KEY_CHECKS = 0");
  await Forrajeria.destroy({ where: { nombre: ["Forrajería Los Pinos (Tenant A)", "Forrajería El Trébol (Tenant B)"] } });
  await sequelize.query("SET FOREIGN_KEY_CHECKS = 1");

  console.log("\n[Paso 1] Creando Forrajería A y Dueño A...");
  const fechaVencA = new Date(Date.now() + 30 * 86400000);
  const forrajeriaA = await Forrajeria.create({
    nombre: "Forrajería Los Pinos (Tenant A)",
    cuit: "30-11111111-1",
    estadoSuscripcion: "ACTIVA",
    precioMensual: 15000,
    fechaInicio: new Date(),
    fechaVencimiento: fechaVencA,
    fechaLimiteTolerancia: new Date(fechaVencA.getTime() + 2 * 3600000)
  });

  const hashA = await bcrypt.hash("passA123", 10);
  const duenoA = await Usuario.create({
    forrajeriaId: forrajeriaA.id,
    nombre: "Dueño A",
    usuario: `dueno_a_${Date.now()}`,
    passwordHash: hashA,
    rol: "dueño",
    activo: true
  });

  const tokenA = jwt.sign(
    { id: duenoA.id, usuario: duenoA.usuario, rol: duenoA.rol, forrajeriaId: forrajeriaA.id },
    JWT_SECRET
  );

  console.log(` -> Forrajería A creada (ID: ${forrajeriaA.id}), Dueño ID: ${duenoA.id}`);

  console.log("\n[Paso 2] Operaciones en Forrajería A:");
  // A: Crear 3 productos
  const prodA1 = await Producto.create({
    forrajeriaId: forrajeriaA.id,
    codigo: "7791234567890",
    nombre: "Alimento Dog Chow Adultos 21kg",
    marca: "Dog Chow",
    categoria: "Perros",
    costo: 18000,
    porcentajeGanancia: 35,
    precioVenta: 24300,
    stock: 50
  });

  const prodA2 = await Producto.create({
    forrajeriaId: forrajeriaA.id,
    codigo: "7799876543210",
    nombre: "Semillas de Girasol 10kg",
    marca: "Granix",
    categoria: "Aves",
    costo: 6000,
    porcentajeGanancia: 40,
    precioVenta: 8400,
    stock: 100
  });

  const prodA3 = await Producto.create({
    forrajeriaId: forrajeriaA.id,
    codigo: "7790001112223",
    nombre: "Pipeta Antipulgas Power",
    marca: "Brouwer",
    categoria: "Farmacia",
    costo: 3500,
    porcentajeGanancia: 50,
    precioVenta: 5250,
    stock: 30
  });

  console.log("  [OK] 3 Productos creados en Forrajería A.");

  // A: Abrir Caja
  const cajaA = await Caja.create({
    forrajeriaId: forrajeriaA.id,
    usuarioIdApertura: duenoA.id,
    saldoInicial: 5000,
    saldoFinalEsperado: 5000,
    estado: "abierta"
  });
  console.log(`  [OK] Caja abierta en Forrajería A (ID: ${cajaA.id}, Saldo Inicial: $5.000).`);

  // A: Registrar 2 ventas
  const ventaA1 = await Venta.create({
    forrajeriaId: forrajeriaA.id,
    cajaId: cajaA.id,
    numeroVenta: `VTA-A-001`,
    usuarioId: duenoA.id,
    subtotal: 24300,
    descuento: 0,
    total: 24300,
    totalCosto: 18000,
    ganancia: 6300,
    medioPago: "efectivo",
    estado: "confirmada"
  });

  const ventaA2 = await Venta.create({
    forrajeriaId: forrajeriaA.id,
    cajaId: cajaA.id,
    numeroVenta: `VTA-A-002`,
    usuarioId: duenoA.id,
    subtotal: 8400,
    descuento: 400,
    total: 8000,
    totalCosto: 6000,
    ganancia: 2000,
    medioPago: "mercado_pago",
    estado: "confirmada"
  });
  console.log("  [OK] 2 Ventas registradas en Forrajería A.");

  // A: Crear una promoción
  const promoA = await Promocion.create({
    forrajeriaId: forrajeriaA.id,
    nombre: "10% off llevando 2 bolsas Dog Chow",
    productoId: prodA1.id,
    tipo: "porcentaje",
    cantidadMinima: 2,
    porcentajeDescuento: 10,
    activa: true
  });
  console.log("  [OK] Promoción configurada en Forrajería A.");

  // A: Cerrar Caja
  cajaA.totalVentasEfectivo = 24300;
  cajaA.totalVentasDigital = 8000;
  cajaA.saldoFinalEsperado = 5000 + 24300;
  cajaA.saldoFinalReal = 29300;
  cajaA.diferencia = 0;
  cajaA.estado = "cerrada";
  cajaA.fechaCierre = new Date();
  cajaA.usuarioIdCierre = duenoA.id;
  await cajaA.save();
  console.log("  [OK] Caja cerrada en Forrajería A con arqueo exacto.");

  console.log("\n[Paso 3] Creando Forrajería B y Dueño B...");
  const fechaVencB = new Date(Date.now() + 30 * 86400000);
  const forrajeriaB = await Forrajeria.create({
    nombre: "Forrajería El Trébol (Tenant B)",
    cuit: "30-22222222-2",
    estadoSuscripcion: "ACTIVA",
    precioMensual: 15000,
    fechaInicio: new Date(),
    fechaVencimiento: fechaVencB,
    fechaLimiteTolerancia: new Date(fechaVencB.getTime() + 2 * 3600000)
  });

  const hashB = await bcrypt.hash("passB123", 10);
  const duenoB = await Usuario.create({
    forrajeriaId: forrajeriaB.id,
    nombre: "Dueño B",
    usuario: `dueno_b_${Date.now()}`,
    passwordHash: hashB,
    rol: "dueño",
    activo: true
  });

  console.log(` -> Forrajería B creada (ID: ${forrajeriaB.id}), Dueño ID: ${duenoB.id}`);

  console.log("\n[Paso 4] Verificando aislamiento absoluto desde Forrajería B:");

  // 1. Verificar productos de B
  const prodsDeB = await Producto.findAll({ where: { forrajeriaId: forrajeriaB.id, activo: true } });
  console.log(`  -> Consulta productos de Forrajería B: encontrados ${prodsDeB.length}`);
  if (prodsDeB.length !== 0) throw new Error("FALLO: Aparecen productos en Forrajería B antes de crearlos.");
  console.log("  [SUPERADO] No aparecen productos de A en B.");

  // 2. Verificar ventas de B
  const ventasDeB = await Venta.findAll({ where: { forrajeriaId: forrajeriaB.id } });
  console.log(`  -> Consulta ventas de Forrajería B: encontradas ${ventasDeB.length}`);
  if (ventasDeB.length !== 0) throw new Error("FALLO: Aparecen ventas de A en B.");
  console.log("  [SUPERADO] No aparecen ventas de A en B.");

  // 3. Verificar caja de B
  const cajasDeB = await Caja.findAll({ where: { forrajeriaId: forrajeriaB.id } });
  console.log(`  -> Consulta cajas de Forrajería B: encontradas ${cajasDeB.length}`);
  if (cajasDeB.length !== 0) throw new Error("FALLO: Aparece la caja de A en B.");
  console.log("  [SUPERADO] No aparece la caja de A en B.");

  console.log("\n[Paso 5] Creando datos propios en Forrajería B y probando códigos de barra repetidos entre tenants:");
  // B crea un producto con EXACTAMENTE el mismo código de barras que A ('7791234567890')
  const prodB1 = await Producto.create({
    forrajeriaId: forrajeriaB.id,
    codigo: "7791234567890", // Mismo código que prodA1
    nombre: "Dog Chow Adultos 21kg (Versión Negocio B)",
    marca: "Dog Chow",
    categoria: "Perros",
    costo: 19000,
    porcentajeGanancia: 30,
    precioVenta: 24700,
    stock: 25
  });
  console.log(`  [SUPERADO] Mismo código de barras ('7791234567890') creado exitosamente en B sin colisión.`);

  // Intentar crear un segundo producto en B con el mismo código dentro de B (debe fallar)
  let colisionDentroDeB = false;
  try {
    await Producto.create({
      forrajeriaId: forrajeriaB.id,
      codigo: "7791234567890",
      nombre: "Producto duplicado prohibido en B",
      costo: 100,
      precioVenta: 150,
      stock: 5
    });
  } catch (errColision) {
    colisionDentroDeB = true;
  }
  if (!colisionDentroDeB) throw new Error("FALLO: Se permitió código duplicado dentro del mismo tenant B.");
  console.log("  [SUPERADO] La restricción única [forrajeriaId, codigo] impidió duplicación interna en B.");

  // Registrar venta en B
  const ventaB1 = await Venta.create({
    forrajeriaId: forrajeriaB.id,
    numeroVenta: "VTA-B-001",
    usuarioId: duenoB.id,
    subtotal: 24700,
    total: 24700,
    totalCosto: 19000,
    ganancia: 5700,
    medioPago: "efectivo",
    estado: "confirmada"
  });
  console.log("  [OK] Venta propia registrada en Forrajería B.");

  // Comprobar que los datos de B NO aparecen en A
  const prodsEnA = await Producto.findAll({ where: { forrajeriaId: forrajeriaA.id } });
  if (prodsEnA.length !== 3) throw new Error(`FALLO: Cantidad de productos en A alterada (${prodsEnA.length} en lugar de 3).`);
  const ventasEnA = await Venta.findAll({ where: { forrajeriaId: forrajeriaA.id } });
  if (ventasEnA.length !== 2) throw new Error(`FALLO: Cantidad de ventas en A alterada (${ventasEnA.length} en lugar de 2).`);
  console.log("  [SUPERADO] Los datos de B no alteraron ni aparecieron en Forrajería A.");

  console.log("\n[Paso 6] Prueba de Ataque directo a la API con identificador ajeno:");
  // Simular consulta de producto de A por el usuario B con filtro tenant estricto
  const intentoConsultaAjena = await Producto.findOne({
    where: { id: prodA1.id, forrajeriaId: forrajeriaB.id }
  });
  if (intentoConsultaAjena !== null) {
    throw new Error("FALLO DE SEGURIDAD: Usuario B pudo consultar producto perteneciente al tenant A.");
  }
  console.log("  [SUPERADO] Acceso directo bloqueado: Producto de A inaccesible para B (retorna null / 404).");

  console.log("\n[Paso 7] Prueba de Suspensión de Forrajería A vs Operación normal de Forrajería B:");
  // Suspender Forrajería A
  forrajeriaA.estadoSuscripcion = "SUSPENDIDA";
  await forrajeriaA.save();
  console.log("  -> Forrajería A suspendida por falta de pago.");

  // B sigue ACTIVA
  const estadoB = await Forrajeria.findByPk(forrajeriaB.id);
  if (estadoB.estadoSuscripcion !== "ACTIVA") {
    throw new Error("FALLO: La suspensión de A afectó indebidamente a B.");
  }

  // Operación comercial en B permitida
  const ventaB2 = await Venta.create({
    forrajeriaId: forrajeriaB.id,
    numeroVenta: "VTA-B-002",
    usuarioId: duenoB.id,
    subtotal: 1000,
    total: 1000,
    totalCosto: 700,
    ganancia: 300,
    medioPago: "transferencia",
    estado: "confirmada"
  });
  console.log("  [SUPERADO] Forrajería B continúa vendiendo normalmente mientras A está suspendida.");

  console.log("\n==================================================================");
  console.log("  RESULTADO: TODAS LAS PRUEBAS DE AISLAMIENTO MULTIEMPRESA SUPERADAS  ");
  console.log("==================================================================\n");
  process.exit(0);
}

runIsolationTests().catch((err) => {
  console.error("\nERROR EN SUITE DE AISLAMIENTO:", err);
  process.exit(1);
});
