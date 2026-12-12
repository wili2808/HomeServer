# Runbook — Latencia alta

> Síntoma: Stremio tarda en abrir catálogos/metadata o la lista de streams; el
> check externo sigue **up** pero p95 supera el objetivo (< 2 s).

## 1. Medir

```bash
# Tiempo total y desglose por endpoint
curl -o /dev/null -s -w 'ready  %{http_code} %{time_total}s\n' https://<host>/health/ready
curl -o /dev/null -s -w 'manifest %{http_code} %{time_total}s\n' https://<host>/c/<configId>/manifest.json
curl -o /dev/null -s -w 'catalog %{http_code} %{time_total}s\n' https://<host>/c/<configId>/catalog/movie/trakt-trending.json
curl -o /dev/null -s -w 'meta    %{http_code} %{time_total}s\n' https://<host>/c/<configId>/meta/movie/tt0133093.json
```

Comparar con la línea base: `/health` < 100 ms, catálogo/meta < 1.5 s.

## 2. Descartar el host

### VPS Oracle

```bash
uptime
free -h
df -h
docker stats --no-stream
```

- CPU al 100% sostenido: revisar scrapers de Comet/MediaFusion.
- RAM agotada + swap: bajar workers o mem_limit.
- Disco lleno: `docker system df`, limpiar imágenes viejas.

### PC (WSL)

```powershell
wsl -e bash -lc "uptime; free -h; df -h"
wsl docker stats --no-stream
```

## 3. Identificar la capa lenta

| Capa | Cómo verificar | Acción |
|---|---|---|
| Addon | `docker logs stremio-unified` con tiempos | Reiniciar; revisar timeouts |
| PostgreSQL | `docker exec unified-db pg_stat_activity` | Conexiones colgadas, locks |
| Redis | `docker exec aiometadata-redis redis-cli ping` | Reiniciar caché |
| Comet | `docker logs --tail 100 comet` | Bajar `EXECUTOR_MAX_WORKERS` |
| MediaFusion | `docker logs --tail 100 mediafusion` | Bajar workers / desactivar scraper |
| AIOStreams | `docker logs --tail 100 aiostreams` | Revisar configuración |
| APIs externas | Logs de Trakt/TMDB/Fanart/RPDB | 429/timeout → bajar concurrencia |
| Real-Debrid | Estado del servicio | Esperar o cambiar proveedor |

## 4. Ajustes rápidos

### Timeouts y concurrencia (`.env.unified`)

```dotenv
STREAM_TOTAL_TIMEOUT_MS=8000
STREAM_PROVIDER_TIMEOUT_MS=5000
TRAKT_TIMEOUT_MS=8000
TMDB_MAX_CONCURRENCY=8
TRAKT_MAX_CONCURRENCY=4
META_DEADLINE_MS=6000
```

Después de cambiar: `docker compose -f <compose> up -d stremio-unified`.

### Backends

- Comet: `FASTAPI_WORKERS=1`, `EXECUTOR_MAX_WORKERS=4`.
- MediaFusion: reducir `IS_SCRAP_FROM_*` o el número de workers.
- Si el problema es un scraper bloqueado por IP de datacenter, desactivarlo.

### Caché

- Confirmar que Redis responde.
- Si la caché está corrupta: reiniciar el contenedor (se repuebla).
- No borrar `unified-db` para “limpiar”: contiene las configs cifradas.

## 5. Si nada mejora

1. Reiniciar el stack: `docker compose -f <compose> restart`.
2. Si persiste, restaurar el último backup en una instancia limpia.
3. Como rollback temporal, volver a la PC (si el cert sigue válido).
4. Documentar el incidente y abrir una tarea de capacidad (más RAM/CPU o
   reducir el stack).

## 6. Confirmar

```bash
curl -o /dev/null -s -w '%{time_total}\n' https://<host>/health/ready
```

- p95 vuelve al objetivo.
- El check externo sigue up y el heartbeat llega.
- Probar un catálogo y un stream reales.
