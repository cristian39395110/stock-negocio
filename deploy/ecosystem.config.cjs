// pm2: proceso de Control de stock con código de barras.
// El instalador lo copia a /var/www/control-stock-codigo-barras/ecosystem.config.cjs
module.exports = {
  apps: [{
    name: 'control-stock',
    cwd: '/var/www/control-stock-codigo-barras/app/backend',
    script: 'server.js',
    exec_mode: 'fork',
    instances: 1,
    // Si algún día se pasa de memoria, se reinicia solo en vez de quitarle RAM a los otros sistemas.
    max_memory_restart: '400M',
    // HOST=127.0.0.1: solo nginx (dentro del servidor) llega al backend. Tienen prioridad sobre el .env.
    env: { NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '3020' },
    out_file: '/var/www/control-stock-codigo-barras/logs/salida.log',
    error_file: '/var/www/control-stock-codigo-barras/logs/errores.log',
    merge_logs: true,
    time: true,
    kill_timeout: 5000
  }]
};
