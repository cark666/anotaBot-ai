# Despliegue en Hetzner

Runbook para publicar AnotaBot IA en un servidor Hetzner Cloud con Docker Compose y Caddy.

## Requisitos

- Servidor Hetzner CX22/CPX11 o superior con Ubuntu 24.04.
- Dominio con acceso a DNS.
- Tokens de Telegram y del proveedor de IA.
- Acceso SSH por clave.

## 1. Preparar el servidor

Entra como root y instala Docker y el firewall:

```bash
apt update && apt upgrade -y
apt install -y ca-certificates curl ufw
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker

ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
```

Crea un usuario de despliegue (recomendado):

```bash
adduser deploy
usermod -aG sudo deploy
usermod -aG docker deploy
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy/
```

Cierra la sesión y vuelve a entrar como `deploy`.

## 2. DNS

Crea un registro `A` (y `AAAA` si usas IPv6) apuntando al servidor:

```
panel.tudominio.com -> IP_DEL_SERVIDOR
```

Espera a que propague antes de arrancar Caddy; si no, el certificado TLS fallará.

## 3. Clonar y configurar

```bash
sudo mkdir -p /opt/anotabot-ia
sudo chown "$USER":"$USER" /opt/anotabot-ia
git clone git@github.com:tu-usuario/tu-repo.git /opt/anotabot-ia
cd /opt/anotabot-ia
```

Copia el entorno de producción y edítalo:

```bash
cp .env.production.example .env
chmod 600 .env
nano .env
```

Valores imprescindibles:

```env
DOMAIN=panel.tudominio.com
JWT_SECRET=<32+ caracteres aleatorios>
ADMIN_EMAIL=...
ADMIN_PASSWORD=<contraseña fuerte>
TELEGRAM_BOT_TOKEN=...
TELEGRAM_MODE=webhook
TELEGRAM_WEBHOOK_SECRET=<secreto largo>
AI_PROVIDER=deepseek
AI_API_KEY=...
AI_MODEL=deepseek-chat
```

Genera secretos con:

```bash
openssl rand -base64 48
```

## 4. Arrancar

```bash
docker compose -f docker-compose.prod.yml up --build -d
docker compose -f docker-compose.prod.yml ps
```

La primera vez aplica las migraciones automáticamente. Crea los datos iniciales:

```bash
docker compose -f docker-compose.prod.yml exec app \
  sh -c 'cd apps/api && ./node_modules/.bin/tsx prisma/seed.ts'
```

Registra el webhook de Telegram (solo en modo webhook):

```bash
docker compose -f docker-compose.prod.yml exec app \
  sh -c 'cd apps/api && ./node_modules/.bin/tsx src/telegram/set-webhook.ts'
```

Comprueba:

```bash
curl -I https://panel.tudominio.com
docker compose -f docker-compose.prod.yml logs --tail=100 app
```

Abre el panel, inicia sesión y envía un mensaje real al bot.

## 5. Operación diaria

```bash
# Logs
docker compose -f docker-compose.prod.yml logs -f app caddy

# Estado
docker compose -f docker-compose.prod.yml ps

# Consola del contenedor
docker compose -f docker-compose.prod.yml exec app sh
```

No publiques el puerto `3000`: Caddy es el único punto de entrada.

## 6. Actualizar

```bash
cd /opt/anotabot-ia
git pull
docker compose -f docker-compose.prod.yml up --build -d
```

Las migraciones pendientes se aplican al arrancar. Revisa los logs después.

### Despliegue automático con GitHub Actions

El repositorio incluye:

- `.github/workflows/ci.yml`: instala, genera Prisma, ejecuta `check`, `test` y `build` en cada push y PR.
- `.github/workflows/deploy.yml`: cuando CI termina en verde en `main`, entra por SSH al servidor y ejecuta `git pull` + `docker compose up --build -d`.

Requisitos en el servidor (una sola vez):

1. El repo ya está clonado en `/opt/anotabot-ia` y el usuario de despliegue puede ejecutar Docker sin `sudo`.
2. El servidor tiene una deploy key de solo lectura del repo para poder hacer `git pull`.
3. El usuario `deploy` autoriza la clave pública de la clave SSH que usará GitHub Actions.

Secretos del repositorio en **Settings → Secrets and variables → Actions**:

| Secreto | Ejemplo | Obligatorio |
| --- | --- | --- |
| `SSH_HOST` | `203.0.113.10` | Sí |
| `SSH_USER` | `deploy` | Sí |
| `SSH_KEY` | clave privada Ed25519 completa | Sí |
| `SSH_PORT` | `22` | No |
| `DEPLOY_PATH` | `/opt/anotabot-ia` | No |

Para crear la clave de despliegue:

```bash
ssh-keygen -t ed25519 -C "github-actions@anotabot" -f deploy_key -N ""
# Clave pública -> ~deploy/.ssh/authorized_keys en el servidor
# Clave privada -> secreto SSH_KEY en GitHub
```

El primer despliegue automático solo funciona si el servidor ya tiene el clon y el `.env`. Si no, completa antes los pasos 1–4 de este runbook.

## 7. Backups

El script usa `sqlite3 .backup`, que es seguro con la base en uso:

```bash
chmod +x deploy/backup.sh
./deploy/backup.sh
```

Cron diario a las 03:00:

```cron
0 3 * * * cd /opt/anotabot-ia && ./deploy/backup.sh >> /var/log/anotabot-backup.log 2>&1
```

Los backups quedan en `backups/app-FECHA.db` y se eliminan a los 14 días. Ajusta con `RETENTION_DAYS`.

### Restaurar

```bash
docker compose -f docker-compose.prod.yml stop app
docker run --rm \
  -v anotabot-ia_app-data:/data \
  -v "$PWD/backups:/backups" \
  alpine:3.20 sh -c 'cp /backups/app-FECHA.db /data/app.db'
docker compose -f docker-compose.prod.yml start app
```

Comprueba el volumen con `docker volume ls` si el nombre no coincide.

## 8. Seguridad

- SSH solo con clave; desactiva el login por contraseña si aún está activo.
- Firewall: solo `22`, `80` y `443`.
- `.env` con permisos `600`, nunca en Git.
- No expongas el puerto `3000`.
- Mantén el sistema actualizado: `apt update && apt upgrade`.
- Opcional: `fail2ban` para SSH.
- Los backups contienen datos de clientes: protégelos y restáuralos solo en el servidor.

## 9. Problemas habituales

**Caddy no obtiene el certificado**
- DNS incorrecto o sin propagar.
- Puertos 80/443 cerrados.
- Revisa `docker compose -f docker-compose.prod.yml logs caddy`.

**La API no arranca**
- En producción exige `JWT_SECRET`, `TELEGRAM_BOT_TOKEN` y `AI_API_KEY`.
- Revisa `docker compose -f docker-compose.prod.yml logs app`.

**Login en bucle**
- El panel debe servirse por HTTPS: la cookie es `Secure` en producción.
- Verifica que `DOMAIN` coincide con el dominio real.

**Webhook responde 401**
- `TELEGRAM_WEBHOOK_SECRET` no coincide entre `.env` y Telegram.
- Vuelve a ejecutar el comando de registro del webhook.

**Error de permisos en SQLite**
- El volumen debe pertenecer al usuario `node` del contenedor.
- Si migras un volumen antiguo:
  ```bash
  docker run --rm -v anotabot-ia_app-data:/data alpine:3.20 \
    chown -R 1000:1000 /data
  ```

## 10. Límites

- SQLite y el bot asumen una única instancia; no escales horizontalmente.
- Para varios servidores, migra a PostgreSQL y separa el bot del proceso web.
- Si el tráfico crece, mueve el panel a un CDN y mantén la API en Hetzner.
