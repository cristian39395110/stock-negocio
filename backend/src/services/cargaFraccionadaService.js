const D = require('./cantidadesService');

// El modo sólo describe el alta: el inventario sigue usando la unidad base existente.
function normalizarCarga(body) {
  if (body.modoCarga === undefined) return body; // Clientes y productos anteriores.
  if (!['liquido', 'bolsa'].includes(body.tipoComercial) || !['directo', 'envases'].includes(body.modoCarga)) {
    throw new Error('Modalidad de carga inválida.');
  }
  if (body.modoCarga === 'envases') {
    if (body.controlEnvases === false) throw new Error('La carga por envases requiere su control físico.');
    return { ...body, unidadBase: body.tipoComercial === 'liquido' ? 'litro' : 'kg', controlEnvases: true, permiteDecimal: true };
  }
  if (body.controlEnvases === true || body.envasesAbiertos?.length || Number(body.stockAbierto || 0)) {
    throw new Error('La carga directa no puede incluir envases.');
  }
  D.quantity(body.cantidadDisponible);
  D.cost(body.costoCompra);
  return { ...body, unidadBase: body.tipoComercial === 'liquido' ? 'litro' : 'kg',
    controlEnvases: false, permiteDecimal: true, contenidoEnvase: 1,
    cantidadComprada: body.cantidadDisponible, envasesAbiertos: [] };
}

module.exports = { normalizarCarga };
