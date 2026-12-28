import {
  Apple, Beef, Beer, Box, Candy, Carrot, Coffee, Cookie, Croissant, CupSoda, Droplet, Egg, Fish, Leaf, Milk, ScrollText, Wheat, Wine, Wrench
} from 'lucide-react';
import { iconoCategoria } from '../SelectorProductosVenta';

// Primero lo que dice el nombre ("Yerba", "Leche"); si no, el ícono de la categoría.
const TIPOS = [
  [/gaseosa|coca|pepsi|sprite|fanta|jugo|agua mineral|soda|gatorade|bebida/, CupSoda, 'azul'],
  [/cerveza/, Beer, 'ambar'], [/\bvinos?\b|fernet|aperitivo/, Wine, 'rosa'],
  [/leche|yogur|crema|manteca|queso|l[aá]cteo/, Milk, 'azul'], [/huevo/, Egg, 'ambar'],
  [/yerba|\bt[eé]\b/, Leaf, 'verde'], [/caf[eé]/, Coffee, 'marron'],
  [/gallet|bizcoch|alfajor/, Cookie, 'ambar'], [/caramelo|chocolate|golosina|chicle|chupet[ií]n/, Candy, 'rosa'],
  [/\bpan\b|factura|panader/, Croissant, 'marron'],
  [/arroz|fideo|harina|avena|polenta|az[uú]car|legumbre|lenteja/, Wheat, 'ambar'],
  [/aceite|vinagre/, Droplet, 'ambar'], [/at[uú]n|pescad|sardina/, Fish, 'azul'],
  [/carne|carnicer|embutido|chorizo|morcilla|fiambre|jam[oó]n|salame|salchicha|pollo/, Beef, 'rosa'],
  [/verdura|papa\b|cebolla|zanahoria|tomate/, Carrot, 'naranja'], [/fruta|manzana|banana|naranja/, Apple, 'rosa'],
  [/papel|rollo|servilleta/, ScrollText, 'gris'], [/ferreter|tornillo|clavo|cable|herramienta/, Wrench, 'gris']
];

const deMascota = texto => /perr|gatos?\b|gatit|mascota|balancead|alimento/.test(texto);
const tipoDe = (nombre, categoria) => TIPOS.find(([r]) => r.test(nombre)) || TIPOS.find(([r]) => r.test(categoria));

/** Color suave del ícono, según el tipo de producto. */
export function colorProducto(p) {
  const nombre = String(p?.nombre || '').toLowerCase(), categoria = String(p?.categoria || '').toLowerCase();
  return deMascota(`${nombre} ${categoria}`) ? 'naranja' : tipoDe(nombre, categoria)?.[2] || 'lila';
}

export function iconoProducto(p) {
  const nombre = String(p?.nombre || '').toLowerCase(), categoria = String(p?.categoria || '').toLowerCase();
  // "Alimento para perro sabor carne" es para perro.
  if (deMascota(`${nombre} ${categoria}`)) return iconoCategoria(`${categoria} ${nombre}`);
  const tipo = tipoDe(nombre, categoria);
  return tipo ? tipo[1] : iconoCategoria(`${categoria} ${nombre}`) || Box;
}
