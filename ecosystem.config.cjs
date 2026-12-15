// pm2: mantiene el bot encendido 24/7 y lo reinicia si se cae.
//   pm2 start ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [
    {
      name: 'massup',
      script: 'dist/index.js',
      cwd: __dirname,
      env: { NODE_ENV: 'production' },
      max_memory_restart: '500M',
      // Espera creciente entre reinicios (5 s, 7,5 s, 11 s… hasta el tope de pm2, 15 s). Si Discord
      // está caído al arrancar, no se gastan los logins diarios con un reinicio cada 5 s. Se
      // vuelve a 5 s cuando el bot lleva 30 s en marcha.
      exp_backoff_restart_delay: 5000,
      time: true,
    },
  ],
};
