#!/usr/bin/env bash
# ============================================================================
# HomeServer - Backup completo (Linux / WSL)
# ============================================================================
# Respalda:
#   - PostgreSQL: unified (siempre), comet/mediafusion (sólo con --all-dbs)
#   - Redis: mediafusion-cache, aiometadata-redis (BGSAVE + dump.rdb)
#   - Volúmenes: AIOStreams, AIOMetadata
#   - Configuración: .env, .env.unified, compose/.env, configs/, compose/*.yml
#   - Certificados locales de data/unified/certs (si existen)
#
# Comet y MediaFusion son cachés reconstruibles: por defecto NO se respaldan
# porque pesan varios GB. Usar --all-dbs (o BACKUP_INCLUDE_CACHE_DBS=1) para
# incluirlas.
#
# Genera un .tar.gz (o .tar.gz.age si BACKUP_AGE_RECIPIENT está definido)
# + checksum SHA256 + manifest.txt.
#
# Uso:
#   ./scripts/backup.sh [--dry-run] [--no-db] [--all-dbs] [--no-remote]
#
# Variables (archivo .env.backup o entorno):
#   BACKUP_DIR=./backups
#   BACKUP_RETENTION_DAYS=30
#   BACKUP_INCLUDE_CACHE_DBS=0|1          # incluir dumps de Comet/MediaFusion
#   BACKUP_AGE_RECIPIENT=age1...          # cifra el artefacto local
#   BACKUP_NOTIFY_SUCCESS=0|1
#   RESTIC_REPOSITORY=...                 # opcional: b2:bucket:/path o /ruta/local
#   RESTIC_PASSWORD=...
#   B2_ACCOUNT_ID=... / B2_ACCOUNT_KEY=...
#   TELEGRAM_BOT_TOKEN=... / TELEGRAM_CHAT_ID=...
#   COMPOSE_FILE=compose/docker-compose.yml
# ============================================================================

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT"

# Cargar .env.backup si existe (sin sobrescribir variables ya exportadas).
if [[ -f "$ROOT/.env.backup" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env.backup"
  set +a
fi

BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
COMPOSE_FILE="${COMPOSE_FILE:-compose/docker-compose.yml}"
STAMP="$(date +%Y%m%d-%H%M%S)"
WORK="$BACKUP_DIR/.work-$STAMP"
ARTIFACT_BASE="$BACKUP_DIR/homeserver-backup-$STAMP"
DRY_RUN=0
NO_DB=0
ALL_DBS="${BACKUP_INCLUDE_CACHE_DBS:-0}"
NO_REMOTE=0

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --no-db) NO_DB=1 ;;
    --all-dbs) ALL_DBS=1 ;;
    --no-remote) NO_REMOTE=1 ;;
    -h|--help)
      sed -n '2,40p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Argumento desconocido: $arg" >&2
      exit 2
      ;;
  esac
done

log()  { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }
warn() { printf '[%s] WARN: %s\n' "$(date +%H:%M:%S)" "$*" >&2; }
die()  { printf '[%s] ERROR: %s\n' "$(date +%H:%M:%S)" "$*" >&2; exit 1; }

notify() {
  local status="$1" detail="$2"
  [[ -n "${TELEGRAM_BOT_TOKEN:-}" && -n "${TELEGRAM_CHAT_ID:-}" ]] || return 0
  command -v curl >/dev/null 2>&1 || { warn "curl no disponible; no se envía alerta"; return 0; }
  curl -fsS --max-time 10 \
    "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
    --data-urlencode "chat_id=${TELEGRAM_CHAT_ID}" \
    --data-urlencode "text=[HomeServer] Backup ${status} en $(hostname) — ${detail}" \
    >/dev/null 2>&1 || warn "no se pudo enviar la alerta a Telegram"
}

on_error() {
  local line="$1"
  warn "falló en la línea $line"
  notify "FALLÓ" "línea $line"
  [[ -d "$WORK" ]] && rm -rf "$WORK"
  exit 1
}
trap 'on_error $LINENO' ERR

have() { command -v "$1" >/dev/null 2>&1; }
container_running() {
  docker inspect -f '{{.State.Running}}' "$1" 2>/dev/null | grep -q true
}
volume_exists() {
  docker volume inspect "$1" >/dev/null 2>&1
}

require_docker() {
  if ! have docker; then
    if have wsl && [[ ! -e /proc/version || "$(uname -r)" != *microsoft* ]]; then
      exec wsl -e bash "$(wsl wslpath -a "$0")" "$@"
    fi
    die "docker no está disponible. En Windows usá: wsl -e bash scripts/backup.sh"
  fi
  docker info >/dev/null 2>&1 || die "el demonio Docker no responde"
}

pg_dump_to() {
  local container="$1" user="$2" db="$3" out="$4"
  if ! container_running "$container"; then
    warn "$container no está corriendo; se omite $db"
    return 0
  fi
  log "PostgreSQL: $container/$db"
  docker exec "$container" pg_dump -U "$user" -d "$db" \
    --no-owner --no-acl --clean --if-exists > "$out"
}

redis_dump_to() {
  local container="$1" out="$2"
  if ! container_running "$container"; then
    warn "$container no está corriendo; se omite Redis"
    return 0
  fi
  log "Redis: $container"
  docker exec "$container" redis-cli BGSAVE >/dev/null
  # Esperar a que termine el BGSAVE (máx. 30 s).
  local i
  for i in $(seq 1 30); do
    if docker exec "$container" redis-cli INFO persistence 2>/dev/null \
        | grep -q 'rdb_bgsave_in_progress:0'; then
      break
    fi
    sleep 1
  done
  docker exec "$container" cat /data/dump.rdb > "$out"
}

volume_dump_to() {
  local volume="$1" out="$2"
  if ! volume_exists "$volume"; then
    warn "volumen $volume no existe; se omite"
    return 0
  fi
  log "Volumen: $volume"
  docker run --rm -v "$volume:/data:ro" alpine \
    tar czf - -C /data . > "$out"
}

copy_if_exists() {
  local src="$1" dest="$2"
  if [[ -e "$src" ]]; then
    mkdir -p "$(dirname "$dest")"
    cp -a "$src" "$dest"
  fi
}

write_manifest() {
  local out="$1"
  {
    echo "HomeServer backup"
    echo "timestamp=$STAMP"
    echo "host=$(hostname)"
    echo "user=$(id -un 2>/dev/null || echo unknown)"
    echo "kernel=$(uname -sr)"
    echo "root=$ROOT"
    echo "compose_file=$COMPOSE_FILE"
    echo "cache_dbs=$ALL_DBS"
    echo "docker=$(docker version --format '{{.Server.Version}}' 2>/dev/null || echo unknown)"
    echo
    echo "## Contenedores"
    docker ps --format '{{.Names}}\t{{.Image}}\t{{.Status}}' 2>/dev/null || true
    echo
    echo "## Archivos"
    find "$WORK" -type f -printf '%P\t%s bytes\n' 2>/dev/null | sort || true
  } > "$out"
}

# ── Validaciones ────────────────────────────────────────────────────────────
require_docker
mkdir -p "$BACKUP_DIR"

if (( DRY_RUN )); then
  log "DRY-RUN: se crearían dumps y archivos en $WORK"
  log "DRY-RUN: artefacto esperado: ${ARTIFACT_BASE}.tar.gz[.age]"
  log "DRY-RUN: retención local: ${RETENTION_DAYS} días"
  if [[ "$ALL_DBS" == "1" ]]; then
    log "DRY-RUN: se incluyen Comet/MediaFusion DB (--all-dbs)"
  else
    log "DRY-RUN: Comet/MediaFusion DB omitidas (cachés reconstruibles)"
  fi
  if [[ -n "${BACKUP_AGE_RECIPIENT:-}" ]]; then
    log "DRY-RUN: cifrado age habilitado (${BACKUP_AGE_RECIPIENT:0:12}…)"
  else
    warn "BACKUP_AGE_RECIPIENT vacío: el backup quedará sin cifrar"
  fi
  if [[ -n "${RESTIC_REPOSITORY:-}" && $NO_REMOTE -eq 0 ]]; then
    log "DRY-RUN: restic remoto habilitado (${RESTIC_REPOSITORY})"
  fi
  exit 0
fi

log "=== HomeServer Backup $STAMP ==="
mkdir -p "$WORK"/{postgres,redis,volumes,config}

# ── PostgreSQL ──────────────────────────────────────────────────────────────
if (( NO_DB )); then
  warn "--no-db: se omiten bases de datos y Redis"
else
  # unified-db es irremplazable (configs cifradas). Comet/MediaFusion son
  # cachés enormes y reconstruibles; sólo se incluyen si se piden.
  pg_dump_to unified-db unified unified "$WORK/postgres/unified.sql"
  redis_dump_to mediafusion-cache  "$WORK/redis/mediafusion-cache.rdb"
  redis_dump_to aiometadata-redis  "$WORK/redis/aiometadata-redis.rdb"

  if [[ "$ALL_DBS" == "1" ]]; then
    pg_dump_to comet-db       comet       comet       "$WORK/postgres/comet.sql"
    pg_dump_to mediafusion-db mediafusion mediafusion "$WORK/postgres/mediafusion.sql"
  else
    log "Comet/MediaFusion DB omitidas (usar --all-dbs para incluirlas)"
  fi
fi

# ── Volúmenes persistentes ──────────────────────────────────────────────────
volume_dump_to compose_aiostreams-data   "$WORK/volumes/aiostreams-data.tar.gz"
volume_dump_to compose_aiometadata-data  "$WORK/volumes/aiometadata-data.tar.gz"

# ── Configuración y secretos ────────────────────────────────────────────────
log "Configuración y secretos"
copy_if_exists "$ROOT/.env"                 "$WORK/config/env"
copy_if_exists "$ROOT/.env.unified"         "$WORK/config/env.unified"
copy_if_exists "$ROOT/compose/.env"         "$WORK/config/compose.env"
copy_if_exists "$ROOT/configs"              "$WORK/config/configs"
copy_if_exists "$ROOT/data/unified/certs"   "$WORK/config/unified-certs"
for f in docker-compose.yml compose/docker-compose.yml compose/*.yml; do
  [[ -f "$ROOT/$f" ]] && copy_if_exists "$ROOT/$f" "$WORK/config/compose-files/$f"
done

write_manifest "$WORK/manifest.txt"

# ── Empaquetar ──────────────────────────────────────────────────────────────
log "Empaquetando"
tar -czf "${ARTIFACT_BASE}.tar.gz" \
  --exclude='./config/configs/*/logs' \
  --exclude='*.log' \
  -C "$WORK" .
ARTIFACT="${ARTIFACT_BASE}.tar.gz"

if [[ -n "${BACKUP_AGE_RECIPIENT:-}" ]]; then
  have age || die "BACKUP_AGE_RECIPIENT está definido pero 'age' no está instalado"
  log "Cifrando con age"
  age -r "$BACKUP_AGE_RECIPIENT" -o "${ARTIFACT_BASE}.tar.gz.age" "$ARTIFACT"
  rm -f "$ARTIFACT"
  ARTIFACT="${ARTIFACT_BASE}.tar.gz.age"
else
  warn "BACKUP_AGE_RECIPIENT vacío: el backup quedó SIN cifrar"
fi

sha256sum "$ARTIFACT" > "${ARTIFACT}.sha256"
rm -rf "$WORK"

# ── Restauración remota (restic) ────────────────────────────────────────────
if [[ -n "${RESTIC_REPOSITORY:-}" ]] && (( NO_REMOTE == 0 )); then
  have restic || die "RESTIC_REPOSITORY está definido pero 'restic' no está instalado"
  log "Subiendo a restic: $RESTIC_REPOSITORY"
  export RESTIC_REPOSITORY
  if ! restic snapshots >/dev/null 2>&1; then
    restic init
  fi
  restic backup "$ARTIFACT" "$ARTIFACT.sha256" \
    --tag homeserver --host "$(hostname)"
  restic forget --tag homeserver \
    --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune
fi

# ── Retención local ─────────────────────────────────────────────────────────
log "Retención local: ${RETENTION_DAYS} días"
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'homeserver-backup-*' \
  -mtime +"$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -maxdepth 1 -type d -name '.work-*' \
  -mtime +1 -exec rm -rf {} + 2>/dev/null || true

SIZE="$(du -h "$ARTIFACT" | cut -f1)"
log "OK backup: $ARTIFACT ($SIZE)"
log "Checksum: ${ARTIFACT}.sha256"
if [[ "${BACKUP_NOTIFY_SUCCESS:-0}" == "1" ]]; then
  notify "OK" "$(basename "$ARTIFACT") ($SIZE)"
fi
