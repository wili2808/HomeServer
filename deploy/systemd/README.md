# Backup automático en Linux (VPS Oracle)

Los scripts `scripts/backup.sh` y `scripts/restore.sh` funcionan igual en WSL y
en la VPS. En Linux se programan con un timer de systemd.

## Instalación

```bash
cd ~/homeserver
cp deploy/systemd/homeserver-backup.service /etc/systemd/system/
cp deploy/systemd/homeserver-backup.timer /etc/systemd/system/

sudo systemctl daemon-reload
sudo systemctl enable --now homeserver-backup.timer
```

Verificar:

```bash
systemctl list-timers homeserver-backup.timer
sudo systemctl start homeserver-backup.service
journalctl -u homeserver-backup.service -n 80 --no-pager
```

## Configuración

El servicio lee `~/.env.backup` (creado a partir de `.env.backup.example`).
En la VPS, ajustar:

```dotenv
COMPOSE_FILE=compose/vps.yml
BACKUP_AGE_RECIPIENT=age1...
RESTIC_REPOSITORY=b2:mi-bucket:/homeserver
RESTIC_PASSWORD=...
B2_ACCOUNT_ID=...
B2_ACCOUNT_KEY=...
TELEGRAM_BOT_TOKEN=...
TELEGRAM_CHAT_ID=...
```

> El usuario `ubuntu` debe pertenecer al grupo `docker`:
> `sudo usermod -aG docker ubuntu`.
> Si se usa otro usuario, editar `User=` y `Group=` en el `.service`.

## Verificación mensual

```bash
# Verificación básica (checksum + contenido)
./scripts/verify-backup.sh --latest

# Verificación completa: restaura unified.sql en un Postgres temporal
./scripts/verify-backup.sh --latest --full
```

## Restore

```bash
# Ver qué haría
./scripts/restore.sh --latest --dry-run

# Restaurar de verdad (pide confirmación)
./scripts/restore.sh --latest
```

Los archivos de entorno se dejan como `.env.restore`,
`.env.unified.restore` y `compose/.env.restore` para revisarlos antes de
reemplazar los originales.
