// Rubros de negocio: mismas claves que backend/src/config/rubros.js.
// Solo cambian sugerencias: categorías, orden y textos de los tipos del Alta rápida y ejemplos de promociones.

export const RUBROS = [
  { id: 'forrajeria', nombre: 'Forrajería' },
  { id: 'ferreteria', nombre: 'Ferretería' },
  { id: 'almacen', nombre: 'Almacén' },
  { id: 'limpieza', nombre: 'Artículos de limpieza' },
  { id: 'kiosco', nombre: 'Kiosco' },
  { id: 'verduleria', nombre: 'Verdulería' },
  { id: 'fiambreria', nombre: 'Fiambrería' },
  { id: 'carniceria', nombre: 'Carnicería' },
  { id: 'otro', nombre: 'Otro rubro' }
];

const CONFIG = {
  forrajeria: {
    categorias: ['Alimento perros', 'Alimento gatos', 'Aves y granja', 'Equinos', 'Accesorios', 'Sanidad', 'Limpieza'],
    tipos: ['bolsa', 'unidad', 'pack', 'liquido', 'metro'],
    ejemploNombre: 'Ej.: Alimento perro adulto 20 kg',
    promo: {
      simple: 'Ejemplo: alimento para perro por kilo a $1.800; llevando 5 kilos, $8.000. Si lleva el doble, se aplica dos veces.',
      simpleNombre: 'Ej.: 5 kg de alimento perro $8.000',
      combo: 'Ejemplo: 5 kilos de alimento perro + 5 kilos de alimento gato + 1 comedero por $25.000. Si el carrito tiene el doble, se aplica dos veces; lo que sobra va a precio normal.'
    }
  },
  ferreteria: {
    categorias: ['Tornillería', 'Electricidad', 'Plomería', 'Herramientas', 'Pinturería', 'Jardín', 'Fijaciones'],
    tipos: ['unidad', 'pack', 'metro', 'bolsa', 'liquido'],
    ejemploNombre: 'Ej.: Cable unipolar 2,5 mm rollo 100 m',
    textosTipo: { bolsa: { titulo: 'Por peso', detalle: 'Clavos o tornillos por kilo' } },
    promo: {
      simple: 'Ejemplo: tornillo autoperforante a $60 la unidad; llevando 50, $2.500. Si lleva el doble, se aplica dos veces.',
      simpleNombre: 'Ej.: 50 tornillos 8x1 $2.500',
      combo: 'Ejemplo: 10 metros de cable + 1 cinta aisladora + 2 lámparas LED por $12.000. Si el carrito tiene el doble, se aplica dos veces; lo que sobra va a precio normal.'
    }
  },
  almacen: {
    categorias: ['Almacén', 'Bebidas', 'Lácteos', 'Limpieza', 'Perfumería', 'Golosinas', 'Fiambrería'],
    tipos: ['unidad', 'pack', 'bolsa', 'liquido', 'metro'],
    ejemploNombre: 'Ej.: Gaseosa cola 2,25 L pack x6',
    textosTipo: { bolsa: { titulo: 'Por peso', detalle: 'A granel, por kilo' } },
    promo: {
      simple: 'Ejemplo: gaseosa a $3.000; llevando 2, $5.500. Si lleva el doble, se aplica dos veces.',
      simpleNombre: 'Ej.: 2 gaseosas $5.500',
      combo: 'Ejemplo: 1 yerba + 1 azúcar + 1 paquete de galletitas por $7.000. Si el carrito tiene el doble, se aplica dos veces; lo que sobra va a precio normal.'
    }
  },
  limpieza: {
    categorias: ['Lavandina y desinfectantes', 'Detergentes', 'Pisos', 'Ropa', 'Perfumería', 'Accesorios'],
    tipos: ['liquido', 'unidad', 'pack', 'bolsa', 'metro'],
    ejemploNombre: 'Ej.: Detergente concentrado bidón 5 L',
    textosTipo: { bolsa: { titulo: 'Por peso', detalle: 'Jabón en polvo por kilo' } },
    promo: {
      simple: 'Ejemplo: lavandina suelta a $700 el litro; llevando 5 litros, $3.000. Si lleva el doble, se aplica dos veces.',
      simpleNombre: 'Ej.: 5 L de lavandina $3.000',
      combo: 'Ejemplo: 2 litros de detergente + 2 litros de limpiador de pisos + 1 trapo por $6.500. Si el carrito tiene el doble, se aplica dos veces; lo que sobra va a precio normal.'
    }
  },
  kiosco: {
    categorias: ['Golosinas', 'Bebidas', 'Cigarrillos', 'Almacén', 'Librería', 'Varios'],
    tipos: ['unidad', 'pack', 'liquido', 'bolsa', 'metro'],
    ejemploNombre: 'Ej.: Alfajor triple caja x24',
    textosTipo: { bolsa: { titulo: 'Por peso', detalle: 'Golosinas sueltas por kilo' } },
    promo: {
      simple: 'Ejemplo: alfajor a $900; llevando 3, $2.400. Si lleva el doble, se aplica dos veces.',
      simpleNombre: 'Ej.: 3 alfajores $2.400',
      combo: 'Ejemplo: 1 gaseosa + 1 alfajor por $2.000. Si el carrito tiene el doble, se aplica dos veces; lo que sobra va a precio normal.'
    }
  },
  verduleria: {
    categorias: ['Verduras', 'Frutas', 'Hortalizas de hoja', 'Huevos', 'Almacén', 'Varios'],
    tipos: ['bolsa', 'unidad', 'pack', 'liquido', 'metro'],
    ejemploNombre: 'Ej.: Papa, Tomate redondo, Banana',
    textosTipo: { bolsa: { titulo: 'Por kilo', detalle: 'Bolsa o cajón; se vende por kilo' } },
    promo: {
      simple: 'Ejemplo: papa a $1.000 el kilo; llevando 3 kilos, $2.500. Si lleva el doble, se aplica dos veces.',
      simpleNombre: 'Ej.: 3 kg de papa $2.500',
      combo: 'Ejemplo: 2 kg de papa + 1 kg de cebolla + 1 kg de tomate por $5.000. Si el carrito tiene el doble, se aplica dos veces; lo que sobra va a precio normal.'
    }
  },
  fiambreria: {
    categorias: ['Fiambres', 'Quesos', 'Embutidos', 'Lácteos', 'Panificados', 'Almacén'],
    tipos: ['bolsa', 'unidad', 'pack', 'liquido', 'metro'],
    ejemploNombre: 'Ej.: Jamón cocido, Queso cremoso',
    textosTipo: { bolsa: { titulo: 'Por kilo', detalle: 'Horma o pieza; se vende por gramos' } },
    promo: {
      simple: 'Ejemplo: jamón cocido a $14.000 el kilo; llevando 1 kilo, $12.500. Si lleva el doble, se aplica dos veces.',
      simpleNombre: 'Ej.: 1 kg de jamón cocido $12.500',
      combo: 'Ejemplo: 250 g de jamón + 250 g de queso + 1 pan lactal por $8.000. Si el carrito tiene el doble, se aplica dos veces; lo que sobra va a precio normal.'
    }
  },
  carniceria: {
    categorias: ['Carnicería', 'Embutidos', 'Pollo', 'Achuras', 'Almacén', 'Varios'],
    tipos: ['bolsa', 'unidad', 'pack', 'liquido', 'metro'],
    ejemploNombre: 'Ej.: Chorizo, Pata y muslo',
    textosTipo: { bolsa: { titulo: 'Por kilo', detalle: 'Se vende por peso' } },
    promo: {
      simple: 'Ejemplo: picada a $7.000 el kilo; llevando 2 kilos, $13.000. Si lleva el doble, se aplica dos veces.',
      simpleNombre: 'Ej.: 2 kg de picada $13.000',
      combo: 'Ejemplo: 1 kg de asado + 1 kg de chorizo + 1 bolsa de carbón por $19.000. Si el carrito tiene el doble, se aplica dos veces; lo que sobra va a precio normal.'
    }
  },
  otro: {
    categorias: ['General'],
    tipos: ['unidad', 'pack', 'bolsa', 'liquido', 'metro'],
    ejemploNombre: 'Ej.: Nombre y medida del producto',
    textosTipo: { bolsa: { titulo: 'Por peso', detalle: 'Bolsa, caja o granel; por kilo' } },
    promo: {
      simple: 'Ejemplo: producto a $1.000 la unidad; llevando 3, $2.700. Si lleva el doble, se aplica dos veces.',
      simpleNombre: 'Ej.: 3 unidades $2.700',
      combo: 'Ejemplo: 2 unidades de un producto + 1 de otro por $5.000. Si el carrito tiene el doble, se aplica dos veces; lo que sobra va a precio normal.'
    }
  }
};

/** Configuración del rubro; los negocios anteriores (sin rubro) son forrajerías. */
export const configRubro = rubro => CONFIG[rubro] || CONFIG.forrajeria;

export const nombreRubro = rubro => RUBROS.find(r => r.id === rubro)?.nombre || 'Forrajería';
