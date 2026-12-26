// Prueba del freno de intentos de login (no usa base de datos).
// Ejecutar: node tests/testLimiteLogin.js
const assert = require('node:assert/strict');
const express = require('express');
const limitarIntentosLogin = require('../src/middlewares/limitarIntentosLogin');

async function main() {
  const app = express();
  app.use(express.json());
  // Login falso: la contraseña correcta es "bien".
  app.post('/login', limitarIntentosLogin, (req, res) => {
    if (!req.body.usuario || !req.body.password) return res.status(400).json({ ok: false });
    setTimeout(() => res.status(req.body.password === 'bien' ? 200 : 401).json({ ok: req.body.password === 'bien' }), 5);
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = (usuario, password, ip) => fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(ip ? { 'X-Real-IP': ip } : {}) },
    body: JSON.stringify({ usuario, password })
  }).then(async r => ({ status: r.status, body: await r.json() }));

  let pasadas = 0;
  const check = async (nombre, fn) => { await fn(); pasadas++; console.log(`OK ${nombre}`); };
  try {
    await check('5 contraseñas mal y la 6.ª queda bloqueada (aunque sea la correcta)', async () => {
      for (let i = 0; i < 5; i++) assert.equal((await login('dueno', 'mal', '1.1.1.1')).status, 401);
      const r = await login('dueno', 'bien', '1.1.1.1');
      assert.equal(r.status, 429);
      assert.match(r.body.mensaje, /esperá 15 minutos/);
    });

    await check('el mismo usuario desde otra conexión sigue pudiendo entrar', async () => {
      assert.equal((await login('dueno', 'bien', '2.2.2.2')).status, 200);
    });

    await check('ingresar bien borra los fallidos', async () => {
      for (let i = 0; i < 4; i++) assert.equal((await login('cajero', 'mal', '3.3.3.3')).status, 401);
      assert.equal((await login('cajero', 'bien', '3.3.3.3')).status, 200);
      for (let i = 0; i < 4; i++) assert.equal((await login('cajero', 'mal', '3.3.3.3')).status, 401);
      assert.equal((await login('cajero', 'bien', '3.3.3.3')).status, 200);
    });

    await check('probar muchos usuarios distintos desde una conexión se frena a los 20', async () => {
      for (let i = 0; i < 20; i++) assert.equal((await login(`u${i}`, 'mal', '4.4.4.4')).status, 401);
      assert.equal((await login('otro', 'bien', '4.4.4.4')).status, 429);
    });

    await check('una ráfaga simultánea no pasa el límite', async () => {
      const resultados = await Promise.all(Array.from({ length: 15 }, () => login('rafaga', 'mal', '5.5.5.5')));
      assert.equal(resultados.filter(r => r.status === 401).length, 5);
      assert.equal(resultados.filter(r => r.status === 429).length, 10);
    });

    await check('formulario incompleto no cuenta como intento', async () => {
      for (let i = 0; i < 10; i++) assert.equal((await login('vacio', '', '6.6.6.6')).status, 400);
      assert.equal((await login('vacio', 'bien', '6.6.6.6')).status, 200);
    });

    await check('mayúsculas y espacios en el usuario cuentan como el mismo', async () => {
      for (let i = 0; i < 5; i++) await login(i % 2 ? ' Pepe ' : 'PEPE', 'mal', '7.7.7.7');
      assert.equal((await login('pepe', 'bien', '7.7.7.7')).status, 429);
    });

    console.log(`\n${pasadas} pruebas OK`);
  } finally {
    server.close();
  }
}

main().catch(e => { console.error(e); process.exit(1); });
