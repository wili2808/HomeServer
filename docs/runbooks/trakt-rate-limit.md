# Runbook — Rate limit de Trakt (429)

> Síntoma: catálogos de Trakt vacíos o incompletos, checkmarks ✔️ faltantes,
> acciones (marcar visto/rating) devuelven error, logs con `429 Too Many
> Requests` o `Retry-After`.

## 1. Confirmar

```bash
docker logs --tail 200 stremio-unified | grep -Ei 'trakt|429|rate'
```

Señales típicas:

- `[TRAKT] 429` o `Too Many Requests`;
- catálogo `trakt-trending` responde `{metas:[]}`;
- `/meta` tarda y cae al fallback sin checkmarks.

Trakt limita por aplicación y por usuario. Con varios catálogos abiertos y
varios dispositivos, la concurrencia se multiplica.

## 2. Bajar la concurrencia (lo más efectivo)

En `.env.unified`:

```dotenv
TRAKT_MAX_CONCURRENCY=2
API_QUEUE_LIMIT=200
TRAKT_TIMEOUT_MS=8000
```

Aplicar:

```bash
docker compose -f <compose> up -d stremio-unified
```

Si el problema persiste, bajar a `1` temporalmente.

## 3. Aprovechar la caché

- Los catálogos se cachean (`CATALOG_CACHE_TTL=120`, stale 300 s).
- `meta` se cachea 10 min (stale 30 min).
- No reducir estos TTL para “ver cambios al instante”: multiplica los llamados.

Verificar que Redis responde (si está configurado):

```bash
docker exec aiometadata-redis redis-cli ping
```

## 4. Verificar tokens y app de Trakt

```bash
curl -fsS http://127.0.0.1:3334/auth/trakt/status
```

- Si el token expiró, reconectar desde `/configure` (Device Code Flow).
- Confirmar `TRAKT_CLIENT_ID` correcto y que la app no fue eliminada en Trakt.
- Un token revocado genera 401, no 429; no confundir.

## 5. Esperar la ventana

Trakt devuelve `Retry-After`. El addon reintenta con backoff, pero si el límite
es agresivo:

1. dejar de abrir catálogos nuevos durante 5–15 min;
2. confirmar que el log deja de mostrar 429;
3. volver a `TRAKT_MAX_CONCURRENCY` normal (4) y observar.

## 6. Si sólo falla una operación

| Operación | Causa frecuente | Acción |
|---|---|---|
| Catálogos | Muchos refrescos | Subir TTL / bajar concurrencia |
| Checkmarks | `/sync` pesado | Cachear; abrir menos series a la vez |
| Marcar visto | Rate limit de escritura | Reintentar más tarde |
| Rating | Token sin permiso | Reconectar Trakt |

## 7. Confirmar recuperación

```bash
curl -fsS http://127.0.0.1:3334/c/<configId>/catalog/movie/trakt-trending.json | head -c 200
```

- El catálogo devuelve metas.
- Abrir una película en Stremio y ver checkmarks.
- Marcar visto y verificar en Trakt.

## 8. Prevención

- `TRAKT_MAX_CONCURRENCY=4` es el default; no subirlo sin necesidad.
- Mantener catálogos razonables (no 20+ en la home).
- Revisar el check externo y los logs tras cada actualización del addon.
