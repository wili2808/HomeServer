# Backups y restauración

> Última revisión: 2026-12-12 (F09).
> Scripts: `scripts/backup.sh`, `scripts/restore.sh`, `scripts/verify-backup.sh`.
> En Windows se usan los wrappers `scripts/backup.ps1` y `scripts/restore.ps1`
> (delegan en WSL).

---

## 1. Estrategia

Un backup sirve sólo si se puede restaurar. Por eso el flujo tiene tres pasos:

1. **Backup** diario de bases, volúmenes y secretos.
2. **Verificación** mensual (checksum, descifrado y restore real en un Postgres temporal).
3. **Copia remota** cifrada fuera del host (restic + Backblaze B2 o similar).

| Qué | Dónde vive | ¿Se respalda? |
|---|---|---|
| Configs cifradas (`configId`) | `unified-db` | ✅ Diario |
| Cachés de Comet / MediaFusion | `comet-db`, `mediafusion-db` | ⚠️ Sólo con `--all-dbs` (pesan GB) |
| Config/users de AIOStreams | volumen `compose_aiostreams-data` | ✅ Diario |
| SQLite/cachés de AIOMetadata | volumen `compose_aiometadata-data` | ✅ Diario |
| Redis (caché) | `mediafusion-cache`, `aiometadata-redis` | ✅ Diario |
| `.env`, `.env.unified`, `compose/.env` | raíz del repo | ✅ Diario |
| `configs/`, compose YAML, certs locales | raíz del repo | ✅ Diario |
| Código, imágenes Docker | Git / registry | ❌ Se reconstruye |
| Video / multimedia | Real-Debrid / `media/` | ❌ Fuera de alcance |

> **`CONFIG_ENCRYPTION_KEY` es crítica.** Sin esa clave, el dump de `unified-db`
> no sirve para recuperar las configuraciones. El backup incluye `.env.unified`,
> donde vive la clave; tratá el artefacto como un secreto.

---

## 2. Qué genera un backup

Cada ejecución crea en `backups/`:

```text
homeserver-backup-YYYYMMDD-HHMMSS.tar.gz       # o .tar.gz.age si está cifrado
homeserver-backup-YYYYMMDD-HHMMSS.tar.gz.sha256
```

Contenido del tar:

```text
manifest.txt                 # fecha, host, versiones, contenedores, tamaños
postgres/unified.sql         # pg_dump --clean --if-exists --no-owner --no-acl
# postgres/comet.sql         # sólo con --all-dbs
# postgres/mediafusion.sql   # sólo con --all-dbs
redis/mediafusion-cache.rdb
redis/aiometadata-redis.rdb
volumes/aiostreams-data.tar.gz
volumes/aiometadata-data.tar.gz
config/env                   # .env
config/env.unified           # .env.unified (incluye CONFIG_ENCRYPTION_KEY)
config/compose.env           # compose/.env
config/configs/              # configs/ del repo
config/compose-files/        # docker-compose.yml + compose/*.yml
config/unified-certs/        # data/unified/certs si existe
```

Si un contenedor o volumen no existe, el script avisa y continúa con el resto.
Un backup parcial es válido, pero revisá los `WARN` en el log.

> **Por qué no se respaldan Comet/MediaFusion por defecto:** son cachés de
> metadata/torrents que se repueblan solas y pesan varios GB (medido: Comet
> ~6.5 GB y MediaFusion ~1 GB en SQL). Incluirlas convierte un backup diario de
> ~80 MB en uno de ~1 GB. Si se quieren conservar, usar `--all-dbs` o
> `BACKUP_INCLUDE_CACHE_DBS=1`.

---

## 3. Uso rápido

### Windows (PC actual)

```powershell
# Backup normal
.\scripts\backup.ps1

# Sólo ver qué haría
.\scripts\backup.ps1 --dry-run

# Sin bases de datos (sólo configuración/volúmenes)
.\scripts\backup.ps1 --no-db

# Incluir también las cachés gigantes de Comet/MediaFusion
.\scripts\backup.ps1 --all-dbs
```

### Linux / VPS

```bash
./scripts/backup.sh
./scripts/backup.sh --dry-run
./scripts/backup.sh --no-db --no-remote
./scripts/backup.sh --all-dbs
```

### Restore

```powershell
# Windows: ver el contenido y simular
.\scripts\restore.ps1 --latest --list
.\scripts\restore.ps1 --latest --dry-run

# Restaurar (pide confirmación)
.\scripts\restore.ps1 --latest
```

```bash
# Linux/VPS
./scripts/restore.sh --latest --dry-run
./scripts/restore.sh --latest
```

> Si el backup se hizo sin `--all-dbs`, `restore.sh` avisa que faltan
> `comet.sql`/`mediafusion.sql` y continúa. Es esperado: esas bases se
> reconstruyen al arrancar Comet/MediaFusion.

### Verificación

```bash
# Checksum + descifrado + contenido mínimo
./scripts/verify-backup.sh --latest

# Restore real de unified.sql en un PostgreSQL temporal
./scripts/verify-backup.sh --latest --full
```

En Windows:

```powershell
wsl -e bash scripts/verify-backup.sh --latest --full
```

---

## 4. Configuración

Copiar el template y completar:

```powershell
Copy-Item .env.backup.example .env.backup
```

```bash
cp .env.backup.example .env.backup
chmod 600 .env.backup
```

Variables principales:

| Variable | Default | Descripción |
|---|---|---|
| `BACKUP_DIR` | `./backups` | Destino local |
| `BACKUP_RETENTION_DAYS` | `30` | Días de retención local |
| `BACKUP_INCLUDE_CACHE_DBS` | `0` | `1` = incluir dumps de Comet/MediaFusion |
| `BACKUP_AGE_RECIPIENT` | vacío | Clave pública age; si está, cifra el tar |
| `BACKUP_AGE_IDENTITY_FILE` | vacío | Clave privada age (sólo restore/verify) |
| `RESTIC_REPOSITORY` | vacío | Repo restic local o `b2:bucket:/path` |
| `RESTIC_PASSWORD` | vacío | Password del repo restic |
| `B2_ACCOUNT_ID` / `B2_ACCOUNT_KEY` | vacío | Credenciales Backblaze B2 |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | vacío | Alertas de fallo |
| `BACKUP_NOTIFY_SUCCESS` | `0` | `1` = avisar también en éxito |
| `COMPOSE_FILE` | `compose/docker-compose.yml` | En VPS: `compose/vps.yml` |

`.env.backup` está en `.gitignore`; nunca se sube al repo.

---

## 5. Cifrado con age

El backup contiene tokens de Trakt, claves de Real-Debrid/TMDB y la
`CONFIG_ENCRYPTION_KEY`. Si se guarda fuera de una máquina de confianza, debe
estar cifrado.

### Generar el par de claves (una vez)

```bash
# Linux/WSL
sudo apt install -y age
mkdir -p ~/.config/homeserver
age-keygen -o ~/.config/homeserver/backup-age.key
```

La salida muestra la clave pública (`age1...`). Guardar:

- **pública** en `.env.backup` (`BACKUP_AGE_RECIPIENT=age1...`);
- **privada** (`backup-age.key`) offline, fuera de la VPS y del repo.

### Cifrar

Con `BACKUP_AGE_RECIPIENT` definido, `backup.sh` genera `.tar.gz.age` y borra el
tar sin cifrar. Si `age` no está instalado, el script falla en vez de generar un
backup inseguro.

### Descifrar / restaurar

```bash
export BACKUP_AGE_IDENTITY_FILE=~/.config/homeserver/backup-age.key
./scripts/verify-backup.sh --latest
./scripts/restore.sh --latest
```

> Sin la clave privada, el backup es irrecuperable. Guardá una copia en un lugar
> seguro (por ejemplo, un gestor de contraseñas o un USB offline).

---

## 6. Copia remota con restic

`restic` cifra y deduplica; es la forma recomendada de sacar el backup del host.

### Instalar

```bash
sudo apt install -y restic
restic version
```

### Configurar Backblaze B2

1. Crear un bucket privado en Backblaze B2 (10 GB gratis).
2. Crear una Application Key con acceso al bucket.
3. Completar `.env.backup`:

```dotenv
RESTIC_REPOSITORY=b2:mi-bucket:/homeserver
RESTIC_PASSWORD=<password-largo>
B2_ACCOUNT_ID=<key-id>
B2_ACCOUNT_KEY=<application-key>
```

El script inicializa el repo si no existe y ejecuta:

```bash
restic backup <artefacto> <checksum> --tag homeserver --host <host>
restic forget --tag homeserver --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune
```

### Verificar / restaurar desde restic

```bash
restic snapshots
restic restore latest --target /tmp/homeserver-restore
./scripts/restore.sh /tmp/homeserver-restore/.../homeserver-backup-....tar.gz.age
```

> El backup local se conserva según `BACKUP_RETENTION_DAYS`; restic aplica su
> propia retención (7 diarios, 4 semanales, 6 mensuales).

---

## 7. Automatización

### Windows (Task Scheduler)

```powershell
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -File D:\HomeServer\scripts\backup.ps1"
$trigger = New-ScheduledTaskTrigger -Daily -At 3:00am
Register-ScheduledTask -TaskName "HomeServer Backup" `
  -Action $action -Trigger $trigger -RunLevel Highest
```

Probar:

```powershell
Start-ScheduledTask -TaskName "HomeServer Backup"
Get-ScheduledTaskInfo -TaskName "HomeServer Backup"
```

### Linux / VPS (systemd)

```bash
cd ~/homeserver
sudo cp deploy/systemd/homeserver-backup.service /etc/systemd/system/
sudo cp deploy/systemd/homeserver-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now homeserver-backup.timer

systemctl list-timers homeserver-backup.timer
sudo systemctl start homeserver-backup.service
journalctl -u homeserver-backup.service -n 80 --no-pager
```

El timer corre todos los días a las 03:00 con hasta 15 minutos de jitter.
`Persistent=true` recupera la ejecución si la VPS estuvo apagada.

---

## 8. Restauración

`restore.sh`:

1. Verifica el checksum.
2. Descifra si es `.age`.
3. Extrae el tar y muestra el manifest.
4. Detiene los servicios (`docker compose stop`).
5. Levanta las bases y restaura los dumps con `psql`.
6. Restaura Redis y los volúmenes.
7. Deja los entornos como `*.restore` (no los sobrescribe).
8. Vuelve a levantar el stack.

### Qué revisar después

```bash
docker compose -f compose/docker-compose.yml ps
curl -fsS http://127.0.0.1:3334/health/ready
```

- Comparar `.env.restore` con `.env` y mover a mano si corresponde.
- Comparar `configs.restore/` con `configs/`.
- Verificar que `CONFIG_ENCRYPTION_KEY` sea la misma que la del backup.
- Abrir `/configure` (ingresar el token en el login) y probar un manifiesto `configId`.

### Restore en una VPS limpia

1. Clonar el repo e instalar Docker.
2. Copiar el artefacto y la clave age.
3. Crear red y volúmenes externos.
4. Ejecutar `restore.sh` con `COMPOSE_FILE=compose/vps.yml`.
5. Revisar `.env.restore`, mover a `.env`/`.env.unified`/`compose/.env`.
6. `docker compose -f compose/vps.yml up -d`.
7. Reinstalar Stremio con la URL nueva.

---

## 9. Retención

| Capa | Política |
|---|---|
| Local | 30 días (`BACKUP_RETENTION_DAYS`) |
| Restic | 7 diarios + 4 semanales + 6 mensuales |
| Verificación | Mensual con `--full` |
| Prueba de restore | Al menos una vez al mes en un entorno de prueba |

> La retención local no reemplaza la remota. Si la VPS se pierde, los backups
> locales se pierden con ella.

---

## 10. Solución de problemas

### `docker no está disponible`

En Windows ejecutar el wrapper `.ps1` o:

```powershell
wsl -e bash scripts/backup.sh
```

Verificar el demonio:

```bash
wsl -u root service docker start
wsl docker info
```

### `pg_dump: error: connection to server ... failed`

El contenedor de la base no está corriendo. El script lo omite y sigue. Para un
backup completo, levantar el stack antes:

```bash
wsl docker compose -f compose/docker-compose.yml up -d
```

### `age: command not found`

```bash
sudo apt install -y age
```

O quitar `BACKUP_AGE_RECIPIENT` para un backup sin cifrar (no recomendado).

### `checksum inválido`

El artefacto se corrompió o se modificó. No restaurar. Probar con otro backup o
descargar de nuevo desde restic/B2.

### `restic: repository is already locked`

Otro proceso está usando el repo. Esperar o:

```bash
restic unlock
```

### El restore deja `*.restore`

Es intencional: los entornos no se sobrescriben automáticamente para evitar
romper credenciales por accidente. Revisar y mover a mano.

---

## 11. Seguridad

- `.env.backup` y la clave privada age **nunca** van al repo.
- El artefacto sin cifrar contiene secretos: borrarlo después de cifrar.
- Restringir permisos: `chmod 600 .env.backup` y `chmod 700 backups/`.
- No subir backups a servicios públicos sin cifrado.
- Rotar credenciales si un backup se filtra.
- Probar el restore antes de necesitarlo.
