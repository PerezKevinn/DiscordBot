#!/usr/bin/env bash
# Instala o actualiza MassUp en el VPS: descarga, compila el bot y el panel y reinicia con pm2.
# Ejecutar como el usuario "massup" dentro de la carpeta del bot:
#   cd ~/massup && bash deploy/deploy.sh
#
# Todo va dentro de main(): bash lee la función entera antes de ejecutarla, así que el script
# sigue igual aunque el git reset de abajo reemplace este mismo archivo a mitad de camino.
set -euo pipefail

main() {
  cd "$(dirname "$0")/.."

  [ -f .env ] || { echo "Falta el archivo .env"; exit 1; }
  grep -q '^DEV_MODE=false' .env || echo "⚠️  Aviso: DEV_MODE no está en false (los comandos solo se registrarán en tu servidor)."

  echo "==> Descargando la última versión"
  # fetch + reset en lugar de pull: si master se reescribe (force-push), el VPS se alinea igual.
  # Ojo: descarta cambios hechos a mano en archivos del repo; .env y data/ no están en git y no se tocan.
  local branch
  branch="$(git rev-parse --abbrev-ref HEAD)"
  git fetch --prune origin "$branch"
  git reset --hard "origin/$branch"

  echo "==> Dependencias y compilación del bot"
  npm ci
  npm run build

  echo "==> Panel web"
  npm run panel:install
  npm run panel:build

  # Copia diaria a las 4:30, si aún no está programada. Un fallo aquí no detiene el despliegue.
  echo "==> Copias de seguridad"
  mkdir -p "$HOME/backups"
  if ! command -v crontab >/dev/null; then
    echo "⚠️  No hay cron: programa deploy/backup.sh a mano."
  elif ! grep -q 'deploy/backup.sh' <<< "$(crontab -l 2>/dev/null)"; then
    { crontab -l 2>/dev/null || true; echo "30 4 * * * bash $PWD/deploy/backup.sh >> $HOME/backups/backup.log 2>&1"; } | crontab - \
      && echo "Copia diaria programada." || echo "⚠️  No se pudo programar la copia diaria."
  fi
  [ -f data/backup-status.json ] || bash deploy/backup.sh || echo "⚠️  Falló la primera copia de seguridad."

  echo "==> (Re)iniciando"
  chmod 600 .env
  pm2 startOrReload ecosystem.config.cjs
  pm2 save
  pm2 status massup
  echo "Hecho. Registros en vivo: pm2 logs massup"
}

main "$@"
exit
