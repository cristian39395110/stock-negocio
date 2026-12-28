import {
  Apple, Beef, Beer, Box, Candy, Carrot, Coffee, Cookie, Croissant, CupSoda, Droplet, Egg, Fish, Leaf, Milk, ScrollText, Wheat, Wine, Wrench
} from 'lucide-react';
import { iconoCategoria } from '../SelectorProductosVenta';

// Primero lo que dice el nombre ("Yerba", "Leche"); si no, el ícono de la categoría.
const TIPOS = [
  [/gaseosa|coca|pepsi|sprite|fanta|jugo|agua mineral|soda|gatorade|bebida/, CupSoda],
  [/cerveza/, Beer], [/\bvinos?\b|fernet|aperitivo/, Wine],
  [/leche|yogur|crema|manteca|queso|l[aá]cteo/, Milk], [/huevo/, Egg],
  [/yerba|\bt[eé]\b/, Leaf], [/caf[eé]/, Coffee],
  [/gallet|bizcoch|alfajor/, Cookie], [/caramelo|chocolate|golosina|chicle|chupet[ií]n/, Candy],
  [/\bpan\b|factura|panader/, Croissant],
  [/arroz|fideo|harina|avena|polenta|az[uú]car|legumbre|lenteja/, Wheat],
  [/aceite|vinagre/, Droplet], [/at[uú]n|pescad|sardina/, Fish],
  [/carne|fiambre|jam[oó]n|salame|salchicha|pollo/, Beef],
  [/verdura|papa\b|cebolla|zanahoria|tomate/, Carrot], [/fruta|manzana|banana|naranja/, Apple],
  [/papel|rollo|servilleta/, ScrollText], [/ferreter|tornillo|clavo|cable|herramienta/, Wrench]
];

export function iconoProducto(p) {
  const nombre = String(p?.nombre || '').toLowerCase(), categoria = String(p?.categoria || '').toLowerCase();
  // "Alimento para perro sabor carne" es para perro.
  if (/perr|gatos?\b|gatit|mascota|balancead|alimento/.test(`${nombre} ${categoria}`)) return iconoCategoria(`${categoria} ${nombre}`);
  const tipo = TIPOS.find(([r]) => r.test(nombre)) || TIPOS.find(([r]) => r.test(categoria));
  return tipo ? tipo[1] : iconoCategoria(`${categoria} ${nombre}`) || Box;
}
