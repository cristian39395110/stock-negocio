const D = require('./cantidadesService');
const campos = ['contenidoFisico', 'unidadMedida', 'tipoEnvase'];
function texto(value, campo) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.trim().length > 60 || /[\x00-\x1f\x7f]/.test(value)) throw new Error(`${campo} inválido (máximo 60 caracteres).`);
  return value.trim() || null;
}
function validar(body, actual = {}) {
  const result = {};
  for (const campo of campos) {
    if (body[campo] === undefined) continue;
    const value = body[campo];
    if (campo === 'contenidoFisico') {
      if (value == null || value === '') result[campo] = null;
      else { const q = D.quantity(value); if (q <= 0n) throw new Error('El contenido físico debe ser positivo.'); result[campo] = D.fixed(q); }
    } else result[campo] = texto(value, campo);
  }
  const merged = { ...actual, ...result };
  if ((merged.contenidoFisico != null && merged.contenidoFisico !== '') !== !!merged.unidadMedida) throw new Error('Completá juntos el contenido físico y su unidad de medida.');
  return result;
}
function nombreVisual(p) {
  const contenido = p.contenidoFisico && p.unidadMedida ? ` ${Number(p.contenidoFisico).toLocaleString('es-AR', {maximumFractionDigits:3})} ${p.unidadMedida}` : '';
  return `${p.nombre}${contenido}${p.tipoEnvase ? ` — ${p.tipoEnvase}` : ''}`;
}
module.exports = { validar, nombreVisual };
