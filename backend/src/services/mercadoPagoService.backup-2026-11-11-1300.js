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
    const data = await response.json();
    if (!response.ok) throw new Error(`Mercado Pago respondió ${response.status}: ${data.message || 'Error de servicio'}`);
    return data;
  }
  async crearPlanSuscripcion(forrajeria, precioMensual) {
    if (this.mock) return { id: `test-sub-${forrajeria.id}`, init_point: `https://example.test/suscripcion/${forrajeria.id}` };
    if (!process.env.MERCADOPAGO_ACCESS_TOKEN) return { id: null, init_point: null };
    if (!forrajeria.emailContacto) throw new Error('Se requiere el correo del titular para crear la suscripción.');
    // Si todavía tiene días pagos o de prueba, el primer débito se hace recién cuando terminan.
    const vence = forrajeria.fechaVencimiento ? new Date(forrajeria.fechaVencimiento) : null;
    const inicio = vence && vence.getTime() > Date.now() + 3600000 ? { start_date: vence.toISOString() } : {};
    return this.request('/preapproval', 'POST', {
      reason: `Cuenta Clara - ${forrajeria.nombre}`,
      external_reference: String(forrajeria.id), payer_email: forrajeria.emailContacto,
      auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: Number(precioMensual), currency_id: 'ARS', ...inicio },
      back_url: `${process.env.APP_URL || 'http://localhost:5173'}/suscripcion/confirmacion`, status: 'pending'
    });
  }
  consultarPago(id) { return this.request(`/v1/payments/${encodeURIComponent(id)}`); }
  consultarSuscripcion(id) { return this.request(`/preapproval/${encodeURIComponent(id)}`); }
  consultarCobro(id) { return this.request(`/authorized_payments/${encodeURIComponent(id)}`); }
  buscarPagos(forrajeriaId) { return this.request(`/v1/payments/search?external_reference=${encodeURIComponent(forrajeriaId)}&sort=date_created&criteria=desc&limit=100`); }
  cambiarEstadoSuscripcion(id, status = 'cancelled') { return this.request(`/preapproval/${encodeURIComponent(id)}`, 'PUT', {status}); }
}
module.exports = new MercadoPagoService();
