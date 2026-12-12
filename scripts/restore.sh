#!/usr/bin/env bash
# ============================================================================
# HomeServer - Restore completo (Linux / WSL)
# ============================================================================
# Restaura un backup generado por scripts/backup.sh:
#   - PostgreSQL (unified, comet, mediafusion)
#   - Redis (mediafusion-cache, aiometadata-redis)
#   - Volúmenes (AIOStreams, AIOMetadata)
#   - Configuración y secretos (se dejan como *.restore para revisión)
#
# Uso:
#   ./scripts/restore.sh [backup.tar.gz|backup.tar.gz.age] [opciones]
#
# Opciones:
#   --latest        usa el backup más reciente (default si no se pasa archivo)
#   --list          lista el contenido del backup y sale
#   --dry-run       muestra qué haría, sin tocar nada
#   --yes           no pide confirmación
#   --no-start      no levanta los servicios al terminar
#
# Variables (archivo .env.backup o entorno):
#   BACKUP_DIR=./backups
#   BACKUP_AGE_IDENTITY_FILE=/ruta/age-key.txt
#   COMPOSE_FILE=compose/docker-compose.yml
# ============================================================================

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT"

if [[ -f "$ROOT/.env.backup" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env.backup"
  set +a
fi

BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
COMPOSE_FILE="${COMPOSE_FILE:-compose/docker-compose.yml}"
ARTIFACT=""
MODE="restore"
DRY_RUN=0
ASSUME_YES=0
NO_START=0

for arg in "$@"; do
  case "$arg" in
    --latest) ARTIFACT="" ;;
    --list) MODE="list" ;;
    --dry-run) DRY_RUN=1 ;;
    --yes|-y) ASSUME_YES=1 ;;
    --no-start) NO_START=1 ;;
    -h|--help)
      sed -n '2,34p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    -*)
      echo "Opción desconocida: $arg" >&2
      exit 2
      ;;
    *) ARTIFACT="$arg" ;;
  esac
done

log()  { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }
warn() { printf '[%s] WARN: %s\n' "$(date +%H:%M:%S)" "$*" >&2; }
die()  { printf '[%s] ERROR: %s\n' "$(date +%H:%M:%S)" "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

latest_backup() {
  find "$BACKUP_DIR" -maxdepth 1 -type f \
    \( -name 'homeserver-backup-*.tar.gz.age' -o -name 'homeserver-backup-*.tar.gz' \) \
    -printf '%T@ %p\n' 2>/dev/null \
    | sort -nr | head -1 | cut -d' ' -f2-
}

if [[ -z "$ARTIFACT" ]]; then
  ARTIFACT="$(latest_backup || true)"
  [[ -n "$ARTIFACT" ]] || die "no hay backups en $BACKUP_DIR"
elif [[ ! -f "$ARTIFACT" && -f "$BACKUP_DIR/$ARTIFACT" ]]; then
  ARTIFACT="$BACKUP_DIR/$ARTIFACT"
fi
[[ -f "$ARTIFACT" ]] || die "no existe el archivo: $ARTIFACT"

# Verificar checksum si existe.
if [[ -f "${ARTIFACT}.sha256" ]]; then
  log "Verificando checksum"
  (cd "$(dirname "$ARTIFACT")" && sha256sum -c "$(basename "$ARTIFACT").sha256") \
    || die "checksum inválido"
else
  warn "no hay checksum ${ARTIFACT}.sha256"
fi

# Desencriptar si hace falta.
TMP="$(mktemp -d "${TMPDIR:-/tmp}/homeserver-restore-XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

if [[ "$ARTIFACT" == *.age ]]; then
  have age || die "el backup está cifrado pero 'age' no está instalado"
  [[ -n "${BACKUP_AGE_IDENTITY_FILE:-}" ]] \
    || die "definí BACKUP_AGE_IDENTITY_FILE para descifrar"
  [[ -f "$BACKUP_AGE_IDENTITY_FILE" ]] \
    || die "no existe BACKUP_AGE_IDENTITY_FILE=$BACKUP_AGE_IDENTITY_FILE"
  log "Descifrando con age"
  age -d -i "$BACKUP_AGE_IDENTITY_FILE" -o "$TMP/archive.tar.gz" "$ARTIFACT"
  ARCHIVE="$TMP/archive.tar.gz"
else
  ARCHIVE="$ARTIFACT"
fi

if [[ "$MODE" == "list" ]]; then
  log "Contenido de $ARTIFACT:"
  tar -tzf "$ARCHIVE"
  exit 0
fi

mkdir -p "$TMP/extract"
tar -xzf "$ARCHIVE" -C "$TMP/extract"
EXTRACT="$TMP/extract"
[[ -f "$EXTRACT/manifest.txt" ]] || die "el backup no contiene manifest.txt"

log "Backup: $ARTIFACT"
log "Manifest:"
sed 's/^/  /' "$EXTRACT/manifest.txt" | head -20

if (( DRY_RUN )); then
  log "DRY-RUN: se restaurarían:"
  find "$EXTRACT" -type f -printf '  %P\n' | sort
  log "DRY-RUN: no se modificó nada"
  exit 0
fi

if (( ASSUME_YES == 0 )); then
  warn "esto sobrescribe bases, volúmenes y servicios"
  read -r -p "Continuar? (s/N) " answer
  [[ "$answer" == "s" || "$answer" == "S" ]] || { log "Cancelado"; exit 0; }
fi

have docker || die "docker no está disponible"
docker info >/dev/null 2>&1 || die "el demonio Docker no responde"

log "Deteniendo servicios"
docker compose -f "$COMPOSE_FILE" stop 2>/dev/null || true

# ── Bases de datos ──────────────────────────────────────────────────────────
restore_pg() {
  local container="$1" user="$2" db="$3" file="$4"
  [[ -f "$file" ]] || { warn "falta $file; se omite"; return 0; }
  log "PostgreSQL: $container/$db"
  docker compose -f "$COMPOSE_FILE" up -d "$container" >/dev/null
  # Esperar a que acepte conexiones (máx. 60 s).
  local i
  for i in $(seq 1 60); do
    if docker exec "$container" pg_isready -U "$user" -d "$db" >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  docker exec -i "$container" psql -U "$user" -d "$db" \
    -v ON_ERROR_STOP=1 < "$file"
}

restore_pg unified-db     unified     unified     "$EXTRACT/postgres/unified.sql"
restore_pg comet-db       comet       comet       "$EXTRACT/postgres/comet.sql"
restore_pg mediafusion-db mediafusion mediafusion "$EXTRACT/postgres/mediafusion.sql"

# ── Redis ───────────────────────────────────────────────────────────────────
restore_redis() {
  local container="$1" file="$2"
  [[ -f "$file" ]] || { warn "falta $file; se omite"; return 0; }
  log "Redis: $container"
  docker compose -f "$COMPOSE_FILE" up -d "$container" >/dev/null
  docker compose -f "$COMPOSE_FILE" stop "$container" >/dev/null 2>&1 || true
  docker cp "$file" "$container:/data/dump.rdb"
  docker compose -f "$COMPOSE_FILE" start "$container" >/dev/null 2>&1 || true
}

restore_redis mediafusion-cache  "$EXTRACT/redis/mediafusion-cache.rdb"
restore_redis aiometadata-redis  "$EXTRACT/redis/aiometadata-redis.rdb"

# ── Volúmenes ───────────────────────────────────────────────────────────────
restore_volume() {
  local volume="$1" file="$2"
  [[ -f "$file" ]] || { warn "falta $file; se omite"; return 0; }
  log "Volumen: $volume"
  docker volume create "$volume" >/dev/null
  docker run --rm -v "$volume:/data" -v "$(dirname "$file"):/backup:ro" alpine \
    sh -c "cd /data && tar xzf /backup/$(basename "$file")"
}

restore_volume compose_aiostreams-data  "$EXTRACT/volumes/aiostreams-data.tar.gz"
restore_volume compose_aiometadata-data "$EXTRACT/volumes/aiometadata-data.tar.gz"

# ── Configuración (no sobrescribe; deja .restore) ───────────────────────────
log "Configuración: se deja como *.restore para revisión manual"
restore_env() {
  local src="$1" dest="$2"
  [[ -f "$src" ]] || return 0
  cp -a "$src" "$dest"
  warn "$dest listo (revisar y mover a mano)"
}
restore_env "$EXTRACT/config/env"          "$ROOT/.env.restore"
restore_env "$EXTRACT/config/env.unified"  "$ROOT/.env.unified.restore"
restore_env "$EXTRACT/config/compose.env"  "$ROOT/compose/.env.restore"

if [[ -d "$EXTRACT/config/configs" ]]; then
  rm -rf "$ROOT/configs.restore"
  cp -a "$EXTRACT/config/configs" "$ROOT/configs.restore"
  warn "configs.restore/ listo (comparar antes de reemplazar)"
fi
if [[ -d "$EXTRACT/config/unified-certs" ]]; then
  rm -rf "$ROOT/data/unified/certs.restore"
  cp -a "$EXTRACT/config/unified-certs" "$ROOT/data/unified/certs.restore"
  warn "data/unified/certs.restore/ listo"
fi

# ── Arranque ────────────────────────────────────────────────────────────────
if (( NO_START == 0 )); then
  log "Levantando servicios"
  docker compose -f "$COMPOSE_FILE" up -d
fi

log "Restore completado"
log "Revisá los archivos .restore y luego recreá los servicios si hace falta"
