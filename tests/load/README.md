# Tests de carga (k6)

Scripts de carga para validar el addon antes/después de la migración a la VPS.
**No ejecutar contra producción con VUs altos**: consultan Trakt, Real-Debrid y
los backends reales, y pueden disparar rate limits.

## Requisitos

- [k6](https://k6.io/docs/get-started/installation/) o Docker.
- `BASE_URL` del addon y un `CONFIG_ID` de prueba (no el de la TV).

## Variables

| Variable | Obligatoria | Default | Descripción |
|---|---|---|---|
| `BASE_URL` | ✅ | — | `https://<host>` (sin barra final) |
| `CONFIG_ID` | ✅ | — | 32 hex de `/c/<configId>` |
| `STREAM_ID` | ❌ | `tt0111161:1:1` | Serie:episodio |
| `META_ID` | ❌ | `tt0111161` | Película |
| `CATALOG_ID` | ❌ | `trakt-trending` | Catálogo |
| `VUS` | ❌ | 10–15 | Usuarios virtuales del pico |

## Ejecución

Con k6 instalado:

```bash
export BASE_URL='https://<host>'
export CONFIG_ID='<configId-de-prueba>'

k6 run tests/load/smoke.js
k6 run tests/load/catalog-load.js
k6 run tests/load/meta-load.js
k6 run tests/load/stream-load.js
k6 run tests/load/mixed-load.js
```

Con Docker (sin instalar k6), desde la raíz del repo:

```bash
docker run --rm -i grafana/k6 run - \
  -e BASE_URL="$BASE_URL" -e CONFIG_ID="$CONFIG_ID" \
  < tests/load/smoke.js
```

> El `-` hace que k6 lea el script de stdin; los imports relativos no funcionan
> así. Para los scripts con `common.js`, montar el directorio:
>
> ```bash
> docker run --rm -v "$PWD/tests/load:/scripts" -w /scripts grafana/k6 run \
>   -e BASE_URL="$BASE_URL" -e CONFIG_ID="$CONFIG_ID" mixed-load.js
> ```

## Umbrales

| Script | p95 | p99 | Errores |
|---|---|---|---|
| `smoke.js` | < 1 s | — | 0 |
| `catalog-load.js` | < 800 ms | < 1.5 s | < 1% |
| `meta-load.js` | < 600 ms | < 1 s | < 1% |
| `stream-load.js` | < 1.8 s | < 2.5 s | < 1% |
| `mixed-load.js` | < 1.5 s | < 2.5 s | < 1% |

Los umbrales de catálogo/meta asumen caché caliente. La primera pasada puede
ser más lenta (Trakt/TMDB).

## Interpretación

- **`http_req_failed` alto + 429**: rate limit de Trakt/Real-Debrid. Bajar `VUS`
  y revisar `docs/runbooks/trakt-rate-limit.md`.
- **p99 alto con CPU baja**: esperando a un backend externo; revisar timeouts.
- **p99 alto con CPU alta**: el límite es el addon/VPS; considerar más CPU o
  bajar concurrencia.
- **200 con listas vacías**: los backends fallaron o Real-Debrid bloqueó; no es
  un problema de carga del addon.

## Antes de la migración

1. Crear una config de prueba desde `/configure` (no usar la de la TV).
2. Correr `smoke.js` contra la VPS nueva.
3. Correr `mixed-load.js` con `VUS=10` y comparar con la PC.
4. Archivar el resumen (`k6 run --summary-export`).
