# Runbook — Addon caído

> Síntoma: Stremio no carga catálogos/streams, `/health/ready` falla o el check
> externo (Healthchecks.io/UptimeRobot) marca **down**.

## 1. Confirmar el alcance

```bash
# Desde fuera (o el celular con datos móviles)
curl -fsS -m 10 https://<host>/health/live
curl -fsS -m 10 https://<host>/health/ready
curl -fsS -m 10 https://<host>/c/<configId>/manifest.json | head
```

| Resultado | Interpretación |
|---|---|
| Todo 200 | El addon está vivo; el problema es el cliente/Stremio |
| `/health/live` falla | Proceso/contenedor caído o túnel roto |
| `/health/live` 200, `/health/ready` falla | DB/Redis/backends |
| Sólo el manifiesto falla | Config cifrada o `CONFIG_ENCRYPTION_KEY` |

## 2. Diagnóstico en el host

### PC (Windows/WSL)

```powershell
wsl -u root service docker start
wsl docker compose -f compose/docker-compose.yml ps
wsl docker logs --tail 150 stremio-unified
wsl docker logs --tail 80 unified-db
curl.exe -s http://localhost:3334/health/ready
```

### VPS Oracle

```bash
cd ~/homeserver
docker compose -f compose/vps.yml ps
docker logs --tail 150 stremio-unified
docker logs --tail 80 unified-db
tailscale funnel status
curl -fsS http://127.0.0.1:3334/health/ready
```

## 3. Árbol de decisión

### 3.1 El contenedor no está corriendo

```bash
docker compose -f <compose> up -d stremio-unified
docker compose -f <compose> ps
docker logs --tail 100 stremio-unified
```

Si se reinicia en loop, revisar el log: suele ser `DATABASE_URL`,
`UNIFIED_DB_PASSWORD` o `CONFIG_ENCRYPTION_KEY`.

### 3.2 `unified-db` no está healthy

```bash
docker logs --tail 100 unified-db
docker exec unified-db pg_isready -U unified -d unified
```

- Si el volumen está corrupto, restaurar el último backup:
  `./scripts/restore.sh --latest`.
- Si la contraseña cambió, actualizar `compose/.env` y recrear el contenedor.

### 3.3 El túnel/TLS está roto

**Tailscale Funnel (VPS):**

```bash
tailscale status
sudo tailscale funnel --bg 3334
tailscale funnel status
```

Verificar que la clave del nodo no haya expirado (panel de Tailscale) y que
HTTPS/Funnel sigan habilitados.

**Caddy + sslip.io:**

```bash
docker logs --tail 100 caddy
curl -I http://<host>
sudo ufw status
```

Revisar que 80/443 estén abiertos en la security list de Oracle y en el host.

### 3.4 El addon responde pero Stremio no

- Reinstalar el addon con la URL actual.
- Verificar que `PUBLIC_URL` no tenga barra final ni `http://`.
- Probar el manifiesto en el navegador del celular con datos móviles.
- Confirmar que el `configId` no fue revocado:
  `GET /c/<configId>/manifest.json` → 404 = revocado/expirado.

### 3.5 Disco lleno

```bash
df -h
docker system df
docker image prune -f
docker builder prune -f
```

> No ejecutar `docker system prune -a --volumes` sin backup: borra las bases.

## 4. Recuperación rápida

1. Reiniciar el addon:
   `docker compose -f <compose> restart stremio-unified`
2. Si no alcanza, recrear:
   `docker compose -f <compose> up -d --force-recreate stremio-unified`
3. Si la DB está corrupta, restaurar:
   `./scripts/restore.sh --latest`
4. Si la VPS está comprometida o irrecuperable:
   - restaurar en una instancia nueva con `docs/11-Guia-Oracle-Cloud.md`;
   - o volver temporalmente a la PC (mientras el cert `local-ip.co` siga válido).

## 5. Confirmar recuperación

```bash
curl -fsS https://<host>/health/ready
curl -fsS https://<host>/c/<configId>/manifest.json | head
```

- El check externo debe volver a **up**.
- Healthchecks.io debe recibir el próximo heartbeat (≤ 5 min).
- Probar un catálogo y un stream en Stremio.

## 6. Post-incidente

- Anotar hora de inicio/fin, causa y acción.
- Si fue un cambio de configuración, hacer rollback del commit.
- Si fue un fallo de disco/DB, verificar el backup con
  `./scripts/verify-backup.sh --latest --full`.
- Actualizar este runbook si faltó un paso.
