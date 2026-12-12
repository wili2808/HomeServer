# Runbook — Restaurar un backup

> Cuándo: base corrupta, migración a otra máquina, disco perdido o error humano.
> Procedimiento completo en [`../04-Backups.md`](../04-Backups.md).

## 1. Antes de tocar nada

1. **Detener escrituras**: `docker compose -f <compose> stop stremio-unified`.
2. Identificar el backup a restaurar:

   ```bash
   ./scripts/restore.sh --latest --list
   # o elegir uno explícito
   ./scripts/restore.sh backups/homeserver-backup-YYYYMMDD-HHMMSS.tar.gz --list
   ```

3. Verificar integridad:

   ```bash
   ./scripts/verify-backup.sh <archivo>
   # restore real de unified.sql en un Postgres temporal
   ./scripts/verify-backup.sh <archivo> --full
   ```

## 2. Elegir el tipo de restore

| Situación | Comando |
|---|---|
| Volver a un punto anterior (misma máquina) | `./scripts/restore.sh --latest` |
| Restaurar un archivo puntual | `./scripts/restore.sh <archivo>` |
| Simular sin cambios | `./scripts/restore.sh --latest --dry-run` |
| VPS limpia (migración) | `COMPOSE_FILE=compose/vps.yml ./scripts/restore.sh <archivo>` |

El script verifica el checksum, descifra si es `.age`, detiene los servicios,
restaura PostgreSQL/Redis/volúmenes y deja los entornos como `*.restore`.

## 3. Descifrado (si el backup es `.age`)

```bash
export BACKUP_AGE_IDENTITY_FILE=~/.config/homeserver/backup-age.key
./scripts/restore.sh --latest
```

Sin la clave privada el backup es irrecuperable. Si falta, buscar la copia
offline (USB/gestor de contraseñas).

## 4. Después del restore

```bash
docker compose -f <compose> ps
curl -fsS http://127.0.0.1:3334/health/ready
curl -fsS "http://127.0.0.1:3334/c/<configId>/manifest.json" | head
```

Checklist:

- [ ] `CONFIG_ENCRYPTION_KEY` en `.env.unified` es la misma del backup.
- [ ] Comparar `.env.restore` / `.env.unified.restore` / `compose/.env.restore`
      con los actuales y mover a mano sólo lo necesario.
- [ ] Comparar `configs.restore/` con `configs/`.
- [ ] Probar un catálogo, un meta y un stream en Stremio.
- [ ] Verificar que `user_configs` tiene las filas esperadas:

  ```bash
  docker exec unified-db psql -U unified -d unified -c \
    "SELECT config_id, revoked FROM user_configs;"
  ```

## 5. Si el restore falla

- **Checksum inválido:** no restaurar; probar otro backup o bajarlo de restic.
- **`psql: ON_ERROR_STOP`:** revisar el dump, restaurar en una base vacía:

  ```bash
  docker exec unified-db psql -U unified -d postgres -c \
    "DROP DATABASE unified WITH (FORCE); CREATE DATABASE unified OWNER unified;"
  ./scripts/restore.sh <archivo>
  ```

- **Faltan `comet.sql`/`mediafusion.sql`:** es esperado si el backup se hizo sin
  `--all-dbs`; esas bases se reconstruyen al arrancar.

## 6. Rollback del rollback

Si el restore empeoró la situación, detener todo y volver al backup anterior.
No borrar `backups/` hasta confirmar que el sistema funciona. Si la máquina está
irrecuperable, seguir `../11-Guia-Oracle-Cloud.md` para restaurar en la VPS.
