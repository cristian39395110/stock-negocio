// Prueba del alta de local y caja de Mercado Pago (sin base de datos; Mercado Pago simulado).
// La parte de ciudades consulta el listado público real de Mercado Libre (necesita internet).
// Ejecutar: node tests/testMpSucursal.js
const assert = require('node:assert/strict');
const { Forrajeria } = require('../src/models');
const mp = require('../src/services/mercadoPagoComercioService');

async function main() {
  let pasadas = 0;
  const check = async (nombre, fn) => { await fn(); pasadas++; console.log(`OK ${nombre}`); };

  // ---------- Ciudades (listado real) ----------
  await check('"San luis" se corrige a "San Luis"', async () => {
    assert.deepEqual(await mp._ubicacionOficial({ ciudad: 'san luis', provincia: 'San Luis' }), { ciudad: 'San Luis', zona: 'San Luis' });
  });
  await check('"gral pedernera" se corrige y lleva la zona correcta', async () => {
    assert.equal((await mp._ubicacionOficial({ ciudad: 'gral pedernera', provincia: 'San Luis' })).ciudad, 'General Pedernera');
  });
  await check('Buenos Aires: La Plata cae en la zona G.B.A. Sur', async () => {
    assert.deepEqual(await mp._ubicacionOficial({ ciudad: 'la plata', provincia: 'Buenos Aires' }), { ciudad: 'La Plata', zona: 'Bs.As. G.B.A. Sur' });
  });
  await check('Córdoba sin tilde', async () => {
    assert.equal((await mp._ubicacionOficial({ ciudad: 'alta gracia', provincia: 'Córdoba' })).ciudad, 'Alta Gracia');
  });
  await check('ciudad que no está: error en castellano con las opciones', async () => {
    await assert.rejects(mp._ubicacionOficial({ ciudad: 'Villa Mercedes', provincia: 'San Luis' }), /no tiene "Villa Mercedes".*General Pedernera/);
  });
  await check('cada provincia de la lista trae ciudades', async () => {
    const P = ['Buenos Aires', 'Capital Federal', 'Catamarca', 'Chaco', 'Chubut', 'Córdoba', 'Corrientes', 'Entre Ríos', 'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones', 'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe', 'Santiago del Estero', 'Tierra del Fuego', 'Tucumán'];
    const vacias = [];
    for (const p of P) { const c = await mp.ciudadesDe(p); if (!c?.length) vacias.push(p); }
    assert.deepEqual(vacias, []);
  });

  // ---------- Local y caja (Mercado Pago simulado) ----------
  const fetchReal = global.fetch;
  Forrajeria.findByPk = async () => ({ nombre: 'Mi Forrajería' });
  const cuentaFalsa = () => {
    const c = {
      mpUserId: '123', accessTokenCifrado: mp._cifrar('TOKEN'), refreshTokenCifrado: null, tokenVence: null,
      direccion: JSON.stringify({ calle: 'Barrio 1 de Mayo', numero: '18', ciudad: 'San Luis', ciudadMp: 'San Luis', zonaMp: 'San Luis', provincia: 'San Luis' }),
      storeId: null, posExternalId: null, guardados: [],
      async update(d) { Object.assign(c, d); c.guardados.push(d); }
    };
    return c;
  };
  const simularMP = ({ fallosCaja, localYaExiste = false }) => {
    const llamadas = [];
    global.fetch = async (url, op = {}) => {
      const ruta = String(url).replace('https://api.mercadopago.com', '');
      const cuerpo = op.body ? JSON.parse(op.body) : null;
      llamadas.push({ metodo: op.method || 'GET', ruta, cuerpo });
      const resp = (status, datos) => ({ ok: status < 300, status, json: async () => datos });
      if (ruta === '/users/123/stores' && op.method === 'POST') return localYaExiste ? resp(400, { message: 'external_id already exists' }) : resp(201, { id: 999 });
      if (ruta.startsWith('/users/123/stores/search')) return resp(200, { results: [{ id: 999 }] });
      if (ruta === '/pos' && op.method === 'POST') return fallosCaja-- > 0 ? resp(400, { message: 'External store id does not refer any store' }) : resp(201, { id: 1 });
      if (ruta.startsWith('/pos?external_id')) return resp(200, { results: [] });
      return resp(404, { message: 'no simulado' });
    };
    return llamadas;
  };

  try {
    await check('la caja se reintenta sola si MP todavía no reconoce el local', async () => {
      const cuenta = cuentaFalsa();
      const llamadas = simularMP({ fallosCaja: 2 });
      const inicio = Date.now();
      await mp._asegurarCaja(5, cuenta);
      assert.equal(cuenta.storeId, '999');
      assert.equal(cuenta.posExternalId, 'CC5CAJA1');
      assert.equal(llamadas.filter(l => l.ruta === '/pos' && l.metodo === 'POST').length, 3);
      assert.ok(Date.now() - inicio >= 5500, 'esperó entre intentos');
      const local = llamadas.find(l => l.ruta === '/users/123/stores');
      assert.equal(local.cuerpo.location.city_name, 'San Luis');
      assert.equal(local.cuerpo.location.state_name, 'San Luis');
      assert.equal(typeof local.cuerpo.location.latitude, 'number');
    });

    await check('el local se guarda apenas se crea, aunque la caja falle', async () => {
      const cuenta = cuentaFalsa();
      simularMP({ fallosCaja: 99 });
      await assert.rejects(mp._asegurarCaja(5, cuenta), /todavía está registrando tu local/);
      assert.equal(cuenta.storeId, '999');
      assert.equal(cuenta.posExternalId, null);
    });

    await check('reintento del dueño: el local ya existe y no se vuelve a crear', async () => {
      const cuenta = cuentaFalsa();
      cuenta.storeId = '999';
      const llamadas = simularMP({ fallosCaja: 0 });
      await mp._asegurarCaja(5, cuenta);
      assert.equal(llamadas.filter(l => l.ruta === '/users/123/stores').length, 0);
      assert.equal(cuenta.posExternalId, 'CC5CAJA1');
    });

    await check('local creado en un intento viejo (sin guardar): se encuentra y se sigue', async () => {
      const cuenta = cuentaFalsa();
      simularMP({ fallosCaja: 0, localYaExiste: true });
      await mp._asegurarCaja(5, cuenta);
      assert.equal(cuenta.storeId, '999');
      assert.equal(cuenta.posExternalId, 'CC5CAJA1');
    });
  } finally {
    global.fetch = fetchReal;
  }

  console.log(`\n${pasadas} pruebas OK`);
  process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });
