// Rubros de negocio: se eligen al dar de alta el comercio.
// Solo cambian sugerencias (categorías, tipos del Alta rápida, ejemplos); el sistema es el mismo para todos.
// Los productos de ejemplo usan el mismo contrato que POST /productos (tipoComercial, contenido, costo y precios).

const unidad = (nombre, categoria, costo, precio, stock) => ({ nombre, categoria, tipo: 'unidad', contenido: 1, costo, precios: [precio], stock });
const pack = (nombre, categoria, contenido, costo, precioUnidad, precioPack, stock) => ({ nombre, categoria, tipo: 'pack', contenido, costo, precios: [precioUnidad, precioPack], stock });
const kilo = (nombre, categoria, envase, contenido, costo, precioKilo, precioEnvase, stock) => ({ nombre, categoria, tipo: 'bolsa', envase, contenido, costo, precios: [precioKilo, precioEnvase], stock });
const litro = (nombre, categoria, contenido, costo, precioLitro, precioEnvase, stock) => ({ nombre, categoria, tipo: 'liquido', contenido, costo, precios: [precioLitro, precioEnvase], stock });
const metro = (nombre, categoria, contenido, costo, precioMetro, precioRollo, stock) => ({ nombre, categoria, tipo: 'metro', contenido, costo, precios: [precioMetro, precioRollo], stock });
// Por peso suelto (fiambre, verdura): kilos disponibles sin bolsas; costo y precio por kilo.
const suelto = (nombre, categoria, costoKilo, precioKilo, kilos) => ({ nombre, categoria, tipo: 'bolsa', suelto: true, contenido: 1, costo: costoKilo, precios: [precioKilo], stock: kilos });

const RUBROS = {
  forrajeria: {
    nombre: 'Forrajería',
    categorias: ['Alimento perros', 'Alimento gatos', 'Aves y granja', 'Equinos', 'Accesorios', 'Sanidad', 'Limpieza'],
    ejemplos: [
      kilo('Alimento perro adulto 20 kg', 'Alimento perros', 'bolsa', 20, 24000, 1800, 30000, 3),
      kilo('Alimento gato adulto 10 kg', 'Alimento gatos', 'bolsa', 10, 18000, 2600, 23000, 2),
      kilo('Maíz partido 25 kg', 'Aves y granja', 'bolsa', 25, 9000, 550, 11500, 4),
      kilo('Alimento ponedoras 25 kg', 'Aves y granja', 'bolsa', 25, 12500, 720, 16000, 2),
      unidad('Collar de nylon mediano', 'Accesorios', 1500, 2500, 6),
      unidad('Comedero plástico', 'Accesorios', 1800, 3000, 5),
      unidad('Pipeta antipulgas 10-20 kg', 'Sanidad', 3500, 5500, 10),
      litro('Desinfectante para canil 5 L', 'Limpieza', 5, 6000, 1900, 8500, 2)
    ]
  },
  ferreteria: {
    nombre: 'Ferretería',
    categorias: ['Tornillería', 'Electricidad', 'Plomería', 'Herramientas', 'Pinturería', 'Jardín', 'Fijaciones'],
    ejemplos: [
      pack('Tornillo autoperforante 8 x 1', 'Tornillería', 100, 3000, 60, 4200, 5),
      kilo('Clavo punta París 2 pulgadas', 'Tornillería', 'caja', 25, 50000, 3200, 65000, 1),
      pack('Tarugo de nylon 8 mm', 'Fijaciones', 100, 1500, 30, 2200, 4),
      metro('Cable unipolar 2,5 mm', 'Electricidad', 100, 45000, 750, 60000, 2),
      metro('Manguera de jardín 1/2 pulgada', 'Jardín', 50, 25000, 800, 34000, 1),
      unidad('Lámpara LED 9 W', 'Electricidad', 900, 1500, 20),
      unidad('Cinta aisladora 20 m', 'Electricidad', 700, 1200, 15),
      unidad('Martillo carpintero 500 g', 'Herramientas', 8000, 12500, 3),
      litro('Látex interior blanco 20 L', 'Pinturería', 20, 60000, 4200, 78000, 2)
    ]
  },
  almacen: {
    nombre: 'Almacén',
    categorias: ['Almacén', 'Bebidas', 'Lácteos', 'Limpieza', 'Perfumería', 'Golosinas', 'Fiambrería'],
    ejemplos: [
      unidad('Yerba mate 1 kg', 'Almacén', 3200, 4300, 12),
      unidad('Arroz largo fino 1 kg', 'Almacén', 1300, 1800, 15),
      unidad('Aceite de girasol 1,5 L', 'Almacén', 2900, 3900, 10),
      pack('Gaseosa cola 2,25 L', 'Bebidas', 6, 13200, 3000, 16500, 4),
      unidad('Leche entera 1 L', 'Lácteos', 1000, 1400, 24),
      kilo('Azúcar a granel', 'Almacén', 'bolsa', 50, 55000, 1500, 68000, 1),
      unidad('Lavandina 1 L', 'Limpieza', 600, 950, 12),
      unidad('Galletitas dulces 300 g', 'Golosinas', 1100, 1600, 20)
    ]
  },
  limpieza: {
    nombre: 'Artículos de limpieza',
    categorias: ['Lavandina y desinfectantes', 'Detergentes', 'Pisos', 'Ropa', 'Perfumería', 'Accesorios'],
    ejemplos: [
      litro('Lavandina concentrada 20 L', 'Lavandina y desinfectantes', 20, 9000, 700, 12000, 3),
      litro('Detergente concentrado 5 L', 'Detergentes', 5, 6000, 1700, 8000, 4),
      litro('Limpiador de pisos lavanda 5 L', 'Pisos', 5, 4500, 1300, 6200, 4),
      litro('Suavizante para ropa 5 L', 'Ropa', 5, 5500, 1600, 7500, 3),
      unidad('Escoba de interior', 'Accesorios', 2500, 4000, 6),
      unidad('Trapo de piso gris', 'Accesorios', 800, 1300, 20),
      pack('Esponja de cocina', 'Accesorios', 12, 3600, 450, 4800, 3)
    ]
  },
  kiosco: {
    nombre: 'Kiosco',
    categorias: ['Golosinas', 'Bebidas', 'Cigarrillos', 'Almacén', 'Librería', 'Varios'],
    ejemplos: [
      pack('Alfajor triple', 'Golosinas', 24, 14400, 900, 19000, 2),
      pack('Chicle menta', 'Golosinas', 20, 4000, 300, 5500, 3),
      unidad('Agua mineral 500 ml', 'Bebidas', 500, 900, 24),
      unidad('Gaseosa cola 500 ml', 'Bebidas', 800, 1300, 24),
      unidad('Encendedor', 'Varios', 600, 1100, 15),
      unidad('Birome azul', 'Librería', 300, 600, 30),
      unidad('Galletitas saladas 150 g', 'Almacén', 700, 1100, 12)
    ]
  },
  verduleria: {
    nombre: 'Verdulería',
    categorias: ['Verduras', 'Frutas', 'Hortalizas de hoja', 'Huevos', 'Almacén', 'Varios'],
    ejemplos: [
      suelto('Papa', 'Verduras', 600, 1000, 50),
      suelto('Cebolla', 'Verduras', 700, 1200, 30),
      suelto('Tomate redondo', 'Verduras', 1500, 2500, 20),
      suelto('Banana', 'Frutas', 1200, 2000, 25),
      suelto('Manzana roja', 'Frutas', 1400, 2300, 20),
      unidad('Lechuga criolla (planta)', 'Hortalizas de hoja', 600, 1000, 15),
      pack('Huevos blancos', 'Huevos', 30, 6000, 300, 8000, 3)
    ]
  },
  fiambreria: {
    nombre: 'Fiambrería',
    categorias: ['Fiambres', 'Quesos', 'Embutidos', 'Lácteos', 'Panificados', 'Almacén'],
    ejemplos: [
      suelto('Jamón cocido', 'Fiambres', 9000, 14000, 4),
      suelto('Queso cremoso', 'Quesos', 7000, 11000, 5),
      suelto('Salame milán', 'Embutidos', 12000, 18000, 3),
      suelto('Mortadela', 'Fiambres', 5000, 8000, 4),
      suelto('Queso de máquina', 'Quesos', 8000, 12500, 4),
      unidad('Pan lactal', 'Panificados', 1800, 2800, 10),
      unidad('Manteca 200 g', 'Lácteos', 1500, 2300, 12)
    ]
  },
  carniceria: {
    nombre: 'Carnicería',
    categorias: ['Carnicería', 'Embutidos', 'Pollo', 'Achuras', 'Almacén', 'Varios'],
    ejemplos: [
      suelto('Chorizo', 'Embutidos', 5000, 8000, 10),
      suelto('Morcilla', 'Embutidos', 4000, 6500, 6),
      suelto('Pata y muslo', 'Pollo', 2500, 4000, 15),
      unidad('Carbón 4 kg', 'Varios', 2500, 4000, 10)
    ]
  },
  otro: {
    nombre: 'Otro rubro',
    categorias: ['General'],
    ejemplos: [
      unidad('Producto de ejemplo por unidad', 'General', 1000, 1500, 10),
      pack('Producto de ejemplo en caja', 'General', 12, 9600, 1200, 12500, 2)
    ]
  }
};

// Carnicería: categoría del producto que junta toda la carne de media res (cada corte es una forma de venta con su
// precio) y categoría de los cortes que llevan su propio stock. El frontend usa las mismas (services/carniceria.js).
const CATEGORIA_CARNE_JUNTA = 'Carne por cortes';
const CATEGORIA_CORTES = 'Carnicería';

const RUBRO_POR_DEFECTO = 'forrajeria';
const esRubro = id => Object.prototype.hasOwnProperty.call(RUBROS, id);

module.exports = { CATEGORIA_CARNE_JUNTA, CATEGORIA_CORTES, RUBROS, RUBRO_POR_DEFECTO, esRubro };
