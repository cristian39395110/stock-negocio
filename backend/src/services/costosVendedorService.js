// El vendedor nunca recibe costos, ganancias, márgenes ni el valor del stock. Se saca de TODAS las respuestas del
// servidor en un solo lugar (autenticar.js), así una pantalla o ruta nueva tampoco los muestra por descuido.
const RESERVADO = /costo|ganancia|margen|recargo|valorstock|valorinventario/i;

function sinCostos(cuerpo) {
  if (cuerpo === null || typeof cuerpo !== 'object') return cuerpo;
  return JSON.parse(JSON.stringify(cuerpo), (clave, valor) => (RESERVADO.test(clave) ? undefined : valor));
}

function protegerRespuesta(res) {
  const json = res.json.bind(res);
  res.json = cuerpo => json(sinCostos(cuerpo));
}
module.exports = { sinCostos, protegerRespuesta };
