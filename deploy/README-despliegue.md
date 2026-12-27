# Despliegue automático y alertas

## 1. Despliegue automático desde GitHub

Cada push a `master` pasa por la CI. Si todo compila y los tests pasan, el flujo
`.github/workflows/deploy.yml` entra por SSH al VPS y ejecuta `deploy/deploy.sh`.

La llave que usa GitHub está **limitada**: en el VPS solo puede ejecutar el despliegue,
no abrir una terminal ni hacer nada más.

### En tu PC (Git Bash o PowerShell)

```bash
ssh-keygen -t ed25519 -f massup_deploy -N "" -C "github-deploy-massup"
```

Crea `massup_deploy` (privada) y `massup_deploy.pub` (pública).

### En el VPS, como usuario `massup`

Añade la llave pública a `~/.ssh/authorized_keys` **con la restricción delante**, en una sola línea:

```
command="cd ~/massup && bash deploy/deploy.sh",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ssh-ed25519 AAAA...(contenido de massup_deploy.pub)... github-deploy-massup
```

### En GitHub

Repositorio → Settings → Secrets and variables → Actions → New repository secret:

| Secreto           | Valor                                                                  |
| ----------------- | ---------------------------------------------------------------------- |
| `VPS_HOST`        | IP o dominio del VPS                                                   |
| `VPS_USER`        | `massup`                                                               |
| `VPS_SSH_KEY`     | contenido completo de `massup_deploy` (la privada)                     |
| `VPS_KNOWN_HOSTS` | salida de `ssh-keyscan -t ed25519 <IP del VPS>` ejecutado desde tu PC   |

Después borra `massup_deploy` de tu PC (GitHub ya la guarda cifrada).

Para probarlo sin hacer push: GitHub → Actions → Despliegue → Run workflow.

Sin estos secretos el flujo se salta sin fallar, y puedes seguir desplegando a mano con
`bash deploy/deploy.sh`.

## 2. Alertas de errores en Discord

1. En tu servidor de Discord, crea un canal privado (p. ej. `#alertas-massup`).
2. Ajustes del canal → Integraciones → Webhooks → Nuevo webhook → Copiar URL.
3. En el `.env` del VPS añade `ALERT_WEBHOOK_URL=<esa URL>` y redespliega.

Llegará un aviso cada vez que el bot arranque (si no lo reiniciaste tú, es que se cayó) y
cuando haya errores en comandos, en el panel, en los pagos o en la conexión con Discord.

### Copias de seguridad

El despliegue programa una copia diaria de `data/` a las 4:30 en `~/backups` (14 días). Para que
también salga del VPS (si se pierde el disco, se pierden las locales):

1. Como root: `apt-get install -y rclone`. Como `massup`: `rclone config` y crea el destino `b2`
   (Backblaze B2, con una clave limitada al bucket y `hard_delete` en `true` para que las copias
   viejas se borren de verdad).
2. En el `.env` del VPS añade `RCLONE_REMOTE=b2:<bucket>`.
3. Pruébalo: `bash deploy/backup.sh`. Tiene que decir «Subida a b2:<bucket>».

El bot avisa en el canal de alertas si la última copia tiene más de 36 h o si solo están en el VPS.
Para restaurar, con el bot parado (los `-wal` y `-shm` de la base anterior estropearían la restaurada):

```bash
pm2 stop massup
mv ~/massup/data ~/data-anterior
tar -xzf <copia> -C ~/massup
pm2 start massup
```

### De dónde vienen las instalaciones

Usa `massup.shop/tiktok`, `/youtube`, `/instagram`… en cada perfil y `massup.shop/c/<nombre>` para
cada creador. El bot cuenta los clics en «Añadir» por origen y manda un resumen cada lunes al canal
de alertas, junto con los servidores nuevos y los que se fueron.

## 3. Novedades automáticas en Discord

Tras cada despliegue, el bot publica en un canal las entradas nuevas de `src/data/novedades.ts`.

1. Copia el id del canal (modo desarrollador → clic derecho en el canal → Copiar ID). En el
   servidor de soporte es `#novedades`, de tipo **Anuncios**: así el mensaje llega también a los
   servidores que siguen el canal.
2. Da al bot en ese canal: Ver canal, Enviar mensajes e Insertar enlaces. Para mencionar a un rol
   no mencionable, como `@Avisos`, también Mencionar @everyone.
3. En el `.env` del VPS añade `NEWS_CHANNEL_ID=<id del canal>` y, si quieres mencionar a un rol,
   `NEWS_ROLE_ID=<id del rol>`. Reinicia el bot.

La primera vez solo publica la entrada más reciente; las anteriores se dan por publicadas. Lo ya
publicado se guarda en la base SQLite (documento `novedades`): si lo borras, la próxima vez vuelve
a publicar la más reciente. Con el bot parado:
`sqlite3 ~/massup/data/massup.db "DELETE FROM documents WHERE namespace = 'novedades'"`.

## 4. Estado del bot en Discord

El bot mantiene en un canal un mensaje con su estado y lo edita cada minuto: en línea, ping,
encendido desde, servidores, killboard, API de Albion, versión y memoria. Al reiniciarse lo pone en
«🔄 Reiniciando». Si el bot se cae no puede editarlo, pero el mensaje dice «Actualizado hace X»,
que Discord recalcula solo: si pasa de unos minutos, algo va mal.

1. Crea un canal de solo lectura (p. ej. `#estado`) y copia su id.
2. Da al bot en ese canal: Ver canal, Enviar mensajes, Insertar enlaces y Leer el historial de
   mensajes.
3. En el `.env` del VPS añade `STATUS_CHANNEL_ID=<id del canal>` y reinicia el bot.

El id del mensaje se guarda en la base SQLite (documento `status-message`). Si borras el mensaje, el bot publica
otro en el siguiente minuto. Para avisos cuando el bot está caído de verdad, usa además el monitor
de caídas (sección 5).

## 5. Monitor de caídas

`https://panel.massup.shop/health` responde 200 si el bot está conectado a Discord y 503 si no.
Crea un monitor HTTP gratuito en UptimeRobot (o Better Stack) con esa URL cada 5 minutos.
