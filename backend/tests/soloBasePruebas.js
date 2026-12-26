if (!/test/i.test(process.env.DB_NAME || '')) throw new Error('Pruebas bloqueadas: DB_NAME debe identificar una base de pruebas separada.');
