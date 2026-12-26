// Eliminar un negocio por completo desde el panel del superadmin, y estado de la copia a Drive.
// Corre contra una COPIA de la base (DB_NAME con "test") que tenga datos reales: toma el negocio con más
// datos, lo borra y comprueba que no quede nada suyo en ninguna tabla y que los demás negocios no cambien.
//   Uso:  DB_NAME=forrajeria_test_eliminar node tests/testEliminarNegocio.js
const path = require('path');
const os = require('os');
const fs = require('fs');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('./soloBasePruebas');
const ESTADO = path.join(os.tmpdir(), `respaldo-estado-${Date.now()}.txt`);
process.env.RESPALDO_ESTADO = ESTADO;
const bcrypt = require('bcryptjs');
const sequelize = require('../src/config/database');
const { Usuario, Forrajeria, ClienteCuenta, ItemCuenta, ComprobanteFiscal, ComisionPromotor } = require('../src/models');
const app = require('../src/app');

let base, servidor;
const pedir = async (ruta, { token, method = 'GET', body } = {}) => {
  const r = await fetch(`${base}/api${ruta}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, ...(await r.json()) };
};
const igual = (a, b, msg) => { if (a !== b) throw new Error(`${msg}: esperaba ${JSON.stringify(b)} y vino ${JSON.stringify(a)}`); console.log(`  ✔ ${msg}`); };

// Filas por tabla, separando las del negocio a borrar de las de todos los demás.
async function foto(id) {
  const [tablas] = await sequelize.query("SELECT TABLE_NAME AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'forrajeriaId'");
  const r = {};
  for (const { t } of tablas) {
    const [[f]] = await sequelize.query(`SELECT SUM(forrajeriaId = ?) AS suyo, SUM(forrajeriaId <> ? OR forrajeriaId IS NULL) AS otros FROM \`${t}\``, { replacements: [id, id] });
    r[t] = { suyo: Number(f.suyo || 0), otros: Number(f.otros || 0) };
  }
  const [[n]] = await sequelize.query('SELECT COUNT(*) AS n FROM forrajerias');
  r.forrajerias = { otros: Number(n.n) };
  return r;
}

(async () => {
  servidor = app.listen(0); base = `http://127.0.0.1:${servidor.address().port}`;
  const s = Date.now();
  await Usuario.create({ forrajeriaId: null, nombre: 'SA', usuario: `sa${s}`, passwordHash: await bcrypt.hash('clave-super-123', 4), rol: 'superadmin', activo: true });
  const sa = (await pedir('/auth/login', { method: 'POST', body: { usuario: `sa${s}`, password: 'clave-super-123' } })).token;

  console.log('\n[1] Estado de la copia a Drive');
  igual((await pedir('/superadmin/respaldo', { token: sa })).respaldo.configurado, false, 'sin archivo de estado: "no configurada"');
  fs.writeFileSync(ESTADO, 'OK 2026-11-16 03:00:05 Respaldos Cuenta Clara/2026-11-16\n');
  let r = (await pedir('/superadmin/respaldo', { token: sa })).respaldo;
  igual(r.estado + ' | ' + r.detalle, 'OK | Respaldos Cuenta Clara/2026-11-16', 'copia correcta');
  fs.writeFileSync(ESTADO, 'ERROR 2026-11-16 03:00:05 no se pudo subir a Google Drive.\n');
  r = (await pedir('/superadmin/respaldo', { token: sa })).respaldo;
  igual(r.estado + ' | ' + r.detalle, 'ERROR | no se pudo subir a Google Drive.', 'copia fallida con el motivo');
  fs.unlinkSync(ESTADO);

  // El negocio con más datos de la copia es el que se borra.
  const [[{ id }]] = await sequelize.query('SELECT f.id FROM forrajerias f ORDER BY (SELECT COUNT(*) FROM productos p WHERE p.forrajeriaId = f.id) + (SELECT COUNT(*) FROM ventas v WHERE v.forrajeriaId = f.id) DESC LIMIT 1');
  const negocio = await Forrajeria.findByPk(id);
  const otro = await Forrajeria.findOne({ where: { id: { [require('sequelize').Op.ne]: id } } });
  // Se le agregan datos de módulos que la copia puede no tener: fiado, pago, comisión y factura de prueba.
  const cliente = await ClienteCuenta.create({ forrajeriaId: id, nombre: 'Cliente fiado' });
  await ItemCuenta.create({ forrajeriaId: id, clienteId: cliente.id, descripcion: 'Saldo', tipo: 'saldo_inicial', importeOriginal: 100, saldoOriginal: 100 });
  igual((await pedir(`/superadmin/forrajerias/${id}/pago-excepcional`, { token: sa, method: 'POST', body: { monto: 100, referencia: `t${s}`, motivo: 'prueba' } })).ok, true, 'pago registrado al negocio a borrar');
  await ComisionPromotor.findOrCreate({ where: { forrajeriaId: id }, defaults: { promotorId: 1, monto: 100 } });
  await ComprobanteFiscal.create({ forrajeriaId: id, tipo: 6, letra: 'B', puntoVenta: 1, numero: s % 100000, fecha: '2026-11-15', ambiente: 'homologacion', importeNeto: 100, importeTotal: 100, items: [], estado: 'autorizado', cae: '1' });
  const antes = await foto(id);
  console.log(`\n[2] Se va a borrar «${negocio.nombre}» (id ${id}): ${Object.entries(antes).filter(([, v]) => v.suyo).map(([t, v]) => `${t} ${v.suyo}`).join(', ')}`);

  const resumen = await pedir(`/superadmin/forrajerias/${id}/eliminar`, { token: sa });
  igual(resumen.cuenta.productos, antes.productos.suyo, 'el aviso cuenta los productos');
  igual(resumen.cuenta.ventas, antes.ventas.suyo, 'el aviso cuenta las ventas');

  console.log('\n[3] Protecciones');
  igual((await pedir(`/superadmin/forrajerias/${id}/eliminar`, { token: sa, method: 'POST', body: { confirmacion: 'otro nombre' } })).status, 400, 'con el nombre mal escrito no borra');
  igual(!!(await Forrajeria.findByPk(id)), true, 'el negocio sigue estando');
  const dueno = await Usuario.findOne({ where: { forrajeriaId: otro.id } });
  if (dueno) {
    const jwt = require('jsonwebtoken');
    const tk = jwt.sign({ id: dueno.id, usuario: dueno.usuario, rol: dueno.rol, forrajeriaId: otro.id }, process.env.JWT_SECRET || 'super_secret_jwt_key_saas_forrajerias_2026_xyz!');
    const intento = await pedir(`/superadmin/forrajerias/${id}/eliminar`, { token: tk, method: 'POST', body: { confirmacion: negocio.nombre } });
    igual(intento.status === 401 || intento.status === 403, true, 'un usuario que no es superadmin no puede borrar');
  }
  const real = await ComprobanteFiscal.create({ forrajeriaId: otro.id, tipo: 6, letra: 'B', puntoVenta: 1, numero: (s % 100000) + 1, fecha: '2026-11-15', ambiente: 'produccion', importeNeto: 1, importeTotal: 1, items: [], estado: 'autorizado', cae: '2' });
  igual((await pedir(`/superadmin/forrajerias/${otro.id}/eliminar`, { token: sa, method: 'POST', body: { confirmacion: otro.nombre } })).status, 409, 'con facturas reales de ARCA no se puede borrar');
  await real.destroy();

  console.log('\n[4] Eliminación');
  const fin = await pedir(`/superadmin/forrajerias/${id}/eliminar`, { token: sa, method: 'POST', body: { confirmacion: `  ${negocio.nombre} ` } });
  igual(fin.ok, true, `eliminado: ${fin.mensaje}`);
  const despues = await foto(id);
  const quedan = Object.entries(despues).filter(([, v]) => v.suyo).map(([t, v]) => `${t}=${v.suyo}`);
  igual(quedan.join(', '), '', 'no queda ninguna fila del negocio en ninguna tabla');
  igual(await Forrajeria.findByPk(id), null, 'el negocio ya no existe');
  const cambiados = Object.keys(antes).filter(t => t !== 'forrajerias' && t !== 'auditorias' && antes[t].otros !== despues[t].otros);
  igual(cambiados.join(', '), '', 'los datos de los otros negocios no cambiaron');
  igual(despues.forrajerias.otros, antes.forrajerias.otros - 1, 'solo se borró un negocio');
  igual(despues.auditorias.otros, antes.auditorias.otros + 1, 'queda una línea en la auditoría');
  igual((await pedir(`/superadmin/forrajerias/${id}/eliminar`, { token: sa, method: 'POST', body: { confirmacion: negocio.nombre } })).status, 404, 'borrarlo de nuevo responde "no encontrado"');

  console.log('\nTODAS LAS PRUEBAS DE ELIMINAR NEGOCIO PASARON');
})().catch(e => { console.error('\n✖', e.message); process.exitCode = 1; }).finally(async () => { servidor?.close(); await sequelize.close(); });
