// Cobro mensual del sistema a cada comercio, con la cuenta de Mercado Pago del dueño de Cuenta Clara
// (MERCADOPAGO_ACCESS_TOKEN). Cada comercio tiene su propio "plan" de Mercado Pago con su precio:
// el dueño abre el enlace, entra con SU cuenta de Mercado Pago y queda adherido (no hace falta su correo).
class MercadoPagoService {
  get mock() { return process.env.NODE_ENV === 'test' && process.env.MERCADOPAGO_MOCK === 'true'; }
  async request(resource, method = 'GET', body) {
    const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
    if (!token) throw new Error('Mercado Pago no está configurado.');
    const response = await fetch(`https://api.mercadopago.com${resource}`, {
      method, signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`Mercado Pago respondió ${response.status}: ${data.message || 'Error de servicio'}`);
    return data;
  }

  // Enlace de pago mensual del comercio (plan con su precio). Sin correo: lo completa Mercado Pago.
  async crearPlanPago(forrajeria, precioMensual) {
    if (this.mock) return { id: `test-plan-${forrajeria.id}`, init_point: `https://example.test/pago/${forrajeria.id}` };
    if (!process.env.MERCADOPAGO_ACCESS_TOKEN) return { id: null, init_point: null };
    const plan = await this.request('/preapproval_plan', 'POST', {
      reason: `Cuenta Clara - ${String(forrajeria.nombre || 'Comercio').slice(0, 80)}`,
      auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: Number(precioMensual), currency_id: 'ARS' },
      back_url: `${process.env.APP_URL || 'http://localhost:5173'}/suscripcion`
    });
    if (!plan.id || !plan.init_point) throw new Error('Mercado Pago no devolvió el enlace de pago.');
    return plan;
  }
  // Compatibilidad: el nombre anterior ahora crea el enlace sin correo.
  crearPlanSuscripcion(forrajeria, precioMensual) { return this.crearPlanPago(forrajeria, precioMensual); }

  // Adhesiones (suscripciones) de un plan: aparece una cuando el dueño activa el pago.
  async buscarAdhesiones(planId) {
    if (this.mock || !planId) return { results: [] };
    return this.request(`/preapproval/search?preapproval_plan_id=${encodeURIComponent(planId)}&sort=date_created&criteria=desc&limit=20`);
  }
  // Cobros mensuales de una adhesión (cada uno trae el id del pago real).
  async buscarCobros(preapprovalId) {
    if (this.mock || !preapprovalId) return { results: [] };
    return this.request(`/authorized_payments/search?preapproval_id=${encodeURIComponent(preapprovalId)}&sort=date_created&criteria=desc&limit=50`);
  }
  // Precio nuevo: primero en la adhesión del comercio; si Mercado Pago no lo permite, en su plan.
  async cambiarPrecio({ preapprovalId, planId }, precio) {
    const monto = Number(precio);
    if (preapprovalId) {
      try { return await this.request(`/preapproval/${encodeURIComponent(preapprovalId)}`, 'PUT', { auto_recurring: { transaction_amount: monto, currency_id: 'ARS' } }); }
      catch (e) { if (!planId) throw e; }
    }
    if (planId) return this.request(`/preapproval_plan/${encodeURIComponent(planId)}`, 'PUT', { auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: monto, currency_id: 'ARS' } });
    return null;
  }

  consultarPago(id) { return this.request(`/v1/payments/${encodeURIComponent(id)}`); }
  consultarSuscripcion(id) { return this.request(`/preapproval/${encodeURIComponent(id)}`); }
  consultarCobro(id) { return this.request(`/authorized_payments/${encodeURIComponent(id)}`); }
  buscarPagos(forrajeriaId) { return this.request(`/v1/payments/search?external_reference=${encodeURIComponent(forrajeriaId)}&sort=date_created&criteria=desc&limit=100`); }
  cambiarEstadoSuscripcion(id, status = 'cancelled') { return this.request(`/preapproval/${encodeURIComponent(id)}`, 'PUT', {status}); }
}
module.exports = new MercadoPagoService();
