# Runbook — Rotación de secretos

> Cuándo: sospecha de filtración, cambio de dispositivo, buena práctica anual o
> al migrar a la VPS.

## 1. Inventario de secretos

| Secreto | Dónde vive | Impacto al rotar |
|---|---|---|
| `CONFIG_ENCRYPTION_KEY` | `.env.unified` | Sin re-cifrar, las configs dejan de descifrar |
| `ACTION_SECRET` | `.env.unified` | Los enlaces de acción viejos dan 403 |
| `CONFIGURE_TOKEN` | `.env.unified` | Cookies/headers viejos dan 401; las sesiones firmadas dejan de válidas |
| `SESSION_SECRET` | `.env.unified` | Invalida las cookies de sesión del panel (los usuarios reabren `/configure`) |
| `UNIFIED_DB_PASSWORD` | `compose/.env` + `DATABASE_URL` | El addon no conecta hasta actualizar ambos |
| `TRAKT_CLIENT_ID` / `TRAKT_CLIENT_SECRET` | `.env.unified` + Trakt | Hay que reconectar OAuth |
| `TMDB_API_KEY`, `FANART_API_KEY`, `RPDB_API_KEY`, `MDBLIST_API_KEY` | `.env.unified` | Metadatos/arte fallan hasta actualizar |
| Token de bot Telegram | `.env.unified` + `.env.backup` | Alertas dejan de llegar |
| `RESTIC_PASSWORD` | `.env.backup` | El repo restic no se puede abrir |
| Clave privada `age` | Offline | Sin ella no se puede restaurar |

**Regla:** antes de rotar, hacer un backup y verificarlo:

```bash
./scripts/backup.sh
./scripts/verify-backup.sh --latest --full
```

## 2. `ACTION_SECRET` (sin downtime real)

```bash
# Generar uno nuevo
openssl rand -hex 32
```

1. Reemplazar `ACTION_SECRET` en `.env.unified`.
2. `docker compose -f <compose> up -d stremio-unified`.
3. Los enlaces ya abiertos en Stremio dejan de funcionar (403). Se regeneran al
   reabrir la lista de streams.

Rotar en un momento de poco uso; no requiere detener la base.

## 3. `CONFIGURE_TOKEN` (sin downtime)

1. Generar: `openssl rand -hex 32`.
2. Reemplazar en `.env.unified` y reiniciar el addon.
3. Las sesiones `configure_session` viejas quedan inválidas (firma derivada del
   token si no hay `SESSION_SECRET`; si hay, rotar ambos para invalidar ya).
4. Volver a abrir `/configure` e ingresar el token nuevo en el formulario.

Para invalidar sólo las sesiones del panel (sin cambiar el token), rotar
`SESSION_SECRET` y reiniciar; los scripts con `X-Configure-Token` siguen andando.

## 4. `CONFIG_ENCRYPTION_KEY` (requiere re-cifrar)

**Nunca** cambiar la clave sin re-cifrar: las configs quedarían ilegibles y los
`configId` instalados en Stremio se romperían.

```bash
# 1. Backup verificado
./scripts/backup.sh
./scripts/verify-backup.sh --latest --full

# 2. Detener el addon (evita lecturas/escrituras concurrentes)
docker compose -f <compose> stop stremio-unified

# 3. Dry-run: valida que TODAS las filas descifran con la clave vieja
cd .build/stremio-unified
OLD_CONFIG_ENCRYPTION_KEY='<clave-vieja>' \
CONFIG_ENCRYPTION_KEY='<clave-nueva>' \
DATABASE_URL='postgres://unified:<pass>@127.0.0.1:5432/unified' \
npm run rotate:config-key -- --dry-run

# 4. Rotar de verdad
OLD_CONFIG_ENCRYPTION_KEY='<clave-vieja>' \
CONFIG_ENCRYPTION_KEY='<clave-nueva>' \
DATABASE_URL='postgres://unified:<pass>@127.0.0.1:5432/unified' \
npm run rotate:config-key

# 5. Actualizar CONFIG_ENCRYPTION_KEY en .env.unified y arrancar
docker compose -f <compose> up -d stremio-unified
```

Verificar:

```bash
curl -fsS "http://127.0.0.1:3334/c/<configId>/manifest.json" | head
```

- El `configId` sigue siendo el mismo (no hay que reinstalar Stremio).
- Si el dry-run falla, **no** continuar: restaurar el backup y revisar.

> El script re-cifra todas las filas (incluidas las revocadas) en una sola
> transacción; si una fila no descifra, aborta sin escribir nada.

## 5. `UNIFIED_DB_PASSWORD`

```bash
# 1. Cambiar la contraseña en PostgreSQL
docker exec -it unified-db psql -U unified -d unified -c \
  "ALTER USER unified WITH PASSWORD '<nueva>';"

# 2. Actualizar compose/.env
#    UNIFIED_DB_PASSWORD=<nueva>
#    y, si está definido, DATABASE_URL en .env.unified

# 3. Recrear los contenedores que la usan
docker compose -f <compose> up -d unified-db stremio-unified
```

Verificar `docker logs unified-db` y `/health/ready`.

## 6. API keys externas (Trakt, TMDB, Fanart, RPDB, MDBList)

1. Generar/rotar la clave en el panel del proveedor.
2. Reemplazar en `.env.unified`.
3. Reiniciar el addon.
4. En Trakt: reconectar desde `/configure` si se rotó el client secret.
5. Probar: catálogo, meta con arte y un stream.

## 7. Telegram y restic

- **Telegram:** `/revoke` en BotFather, crear token nuevo, actualizar
  `.env.unified` (alertas del addon) y `.env.backup` (backups), reiniciar.
- **Restic:** crear una clave nueva con `restic key add`, verificar acceso,
  luego `restic key remove <id-viejo>`. Actualizar `RESTIC_PASSWORD` en
  `.env.backup`.

## 8. Clave privada `age`

Si se sospecha que se filtró:

1. Generar un par nuevo: `age-keygen -o ~/.config/homeserver/backup-age.key`.
2. Actualizar `BACKUP_AGE_RECIPIENT` en `.env.backup`.
3. Ejecutar un backup nuevo y verificar con `--full`.
4. Destruir la copia vieja de la clave privada (los backups viejos quedarán
   ilegibles; conservar sólo los que se puedan descifrar con la clave vieja si
   todavía se necesitan).

## 9. Después de rotar

- [ ] `/health/ready` responde 200.
- [ ] El manifiesto de prueba responde 200.
- [ ] Un catálogo y un stream funcionan en Stremio.
- [ ] El backup diario corre y `verify-backup.sh --full` pasa.
- [ ] El heartbeat sigue llegando a Healthchecks.io.
- [ ] Actualizar el gestor de contraseñas y anotar la fecha.
- [ ] Guardar una copia offline de la clave `age` y de `CONFIG_ENCRYPTION_KEY`.
