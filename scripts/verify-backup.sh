#!/usr/bin/env bash
# ============================================================================
# HomeServer - Verificación de backups (Linux / WSL)
# ============================================================================
# Comprueba:
#   1. checksum SHA256
#   2. que el archivo se pueda descifrar (si es .age)
#   3. que el tar contenga manifest.txt, postgres/unified.sql y config/env.unified
#   4. con --full: restaura unified.sql en un PostgreSQL temporal y cuenta filas
#
# Uso:
#   ./scripts/verify-backup.sh [backup.tar.gz|backup.tar.gz.age] [--full]
#   ./scripts/verify-backup.sh --latest --full
#
# Variables:
#   BACKUP_DIR=./backups
#   BACKUP_AGE_IDENTITY_FILE=/ruta/age-key.txt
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
ARTIFACT=""
FULL=0

for arg in "$@"; do
  case "$arg" in
    --full) FULL=1 ;;
    --latest) ARTIFACT="" ;;
    -h|--help)
      sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//'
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
[[ -f "$ARTIFACT" ]] || die "no existe: $ARTIFACT"

log "Verificando $ARTIFACT"

[[ -f "${ARTIFACT}.sha256" ]] || die "falta ${ARTIFACT}.sha256"
(cd "$(dirname "$ARTIFACT")" && sha256sum -c "$(basename "$ARTIFACT").sha256") \
  || die "checksum inválido"
log "Checksum OK"

TMP="$(mktemp -d "${TMPDIR:-/tmp}/homeserver-verify-XXXXXX")"
PG_NAME="homeserver-verify-pg-$$"
cleanup() {
  docker rm -f "$PG_NAME" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

if [[ "$ARTIFACT" == *.age ]]; then
  have age || die "backup cifrado y 'age' no está instalado"
  [[ -n "${BACKUP_AGE_IDENTITY_FILE:-}" ]] || die "definí BACKUP_AGE_IDENTITY_FILE"
  age -d -i "$BACKUP_AGE_IDENTITY_FILE" -o "$TMP/archive.tar.gz" "$ARTIFACT"
  ARCHIVE="$TMP/archive.tar.gz"
  log "Descifrado OK"
else
  ARCHIVE="$ARTIFACT"
fi

mkdir -p "$TMP/extract"
tar -xzf "$ARCHIVE" -C "$TMP/extract"

for required in manifest.txt postgres/unified.sql config/env.unified; do
  [[ -f "$TMP/extract/$required" ]] \
    || die "falta $required en el backup"
done
log "Contenido mínimo OK"
log "Manifest: $(grep -E '^timestamp=' "$TMP/extract/manifest.txt" || true)"

if (( FULL == 0 )); then
  log "OK verificación básica"
  exit 0
fi

have docker || die "docker no está disponible para --full"
docker info >/dev/null 2>&1 || die "el demonio Docker no responde"

log "Restaurando unified.sql en PostgreSQL temporal"
docker run -d --rm --name "$PG_NAME" \
  -e POSTGRES_PASSWORD=verify \
  postgres:17-alpine >/dev/null

for i in $(seq 1 60); do
  if docker exec "$PG_NAME" pg_isready -U postgres >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

docker exec -i "$PG_NAME" psql -U postgres -v ON_ERROR_STOP=1 \
  < "$TMP/extract/postgres/unified.sql" >/dev/null

ROWS="$(docker exec "$PG_NAME" psql -U postgres -tAc \
  'SELECT count(*) FROM user_configs;' | tr -d '[:space:]')"
[[ -n "$ROWS" ]] || die "no se pudo leer user_configs"
log "OK restore completo: user_configs=$ROWS filas"
