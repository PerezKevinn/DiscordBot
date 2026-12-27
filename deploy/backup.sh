#!/usr/bin/env bash
# Copia de seguridad diaria de data/ (base SQLite con configuraciones y pings, puntos, logos y membresías/órdenes de Premium).
# Ejecutar como el usuario "massup". Programarla con cron (crontab -e):
#   30 4 * * * bash /home/massup/massup/deploy/backup.sh >> /home/massup/backups/backup.log 2>&1
#
# Variables opcionales:
#   BACKUP_DIR        carpeta local de copias (por defecto ~/backups)
#   BACKUP_KEEP_DAYS  días que se conservan en local (por defecto 14)
#   RCLONE_REMOTE     destino fuera del VPS, p. ej. "b2:nombre-del-bucket" (requiere rclone configurado).
#                     También se lee del .env del bot.
#
# Al terminar deja data/backup-status.json: el bot lo mira cada día y avisa si las copias fallan.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$HOME/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date +%Y-%m-%d_%H%M)"
FILE="$BACKUP_DIR/massup-data-$STAMP.tar.gz"

if [ -z "${RCLONE_REMOTE:-}" ] && [ -f "$APP_DIR/.env" ]; then
  RCLONE_REMOTE="$(sed -n 's/^RCLONE_REMOTE=//p' "$APP_DIR/.env" | tail -n 1 | tr -d "\r\"'")"
fi

[ -d "$APP_DIR/data" ] || { echo "No existe $APP_DIR/data"; exit 1; }
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

# La base SQLite no se copia tal cual (el bot puede estar escribiendo y parte de lo último está en
# massup.db-wal): se saca antes una copia consistente con VACUUM INTO y esa es la que va al archivo.
SNAP_DIR="$(mktemp -d)"
trap 'rm -rf "$SNAP_DIR"' EXIT
DB_ARGS=()
if [ -f "$APP_DIR/data/massup.db" ]; then
  node --no-warnings -e '
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.argv[1]);
    db.exec("PRAGMA busy_timeout = 10000");
    db.prepare("VACUUM INTO ?").run(process.argv[2]);
    db.close();
  ' "$APP_DIR/data/massup.db" "$SNAP_DIR/massup.db"
  DB_ARGS=(-C "$SNAP_DIR" --transform 's,^massup\.db$,data/massup.db,' massup.db)
fi

# data/cache se regenera sola: no hace falta copiarla.
tar -czf "$FILE" -C "$APP_DIR" --exclude='data/cache' --exclude='data/massup.db*' data "${DB_ARGS[@]}"
chmod 600 "$FILE"
tar -tzf "$FILE" > /dev/null # Comprueba que el archivo se puede leer.
echo "$(date -Is) Copia creada: $FILE ($(du -h "$FILE" | cut -f1))"

# Borra las copias locales con más de KEEP_DAYS días.
find "$BACKUP_DIR" -maxdepth 1 -name 'massup-data-*.tar.gz' -mtime +"$KEEP_DAYS" -delete

# Copia fuera del VPS, si se configuró: sin ella, un fallo del disco se lleva también las copias.
OFFSITE=false
if [ -n "${RCLONE_REMOTE:-}" ]; then
  if rclone copy "$FILE" "$RCLONE_REMOTE"; then
    OFFSITE=true
    echo "$(date -Is) Subida a $RCLONE_REMOTE"
    rclone delete "$RCLONE_REMOTE" --min-age "${KEEP_DAYS}d" --include 'massup-data-*.tar.gz' || true
  else
    echo "$(date -Is) ERROR: no se pudo subir a $RCLONE_REMOTE"
  fi
fi

printf '{"at":%s,"offsite":%s}\n' "$(date +%s)" "$OFFSITE" > "$APP_DIR/data/backup-status.json"
