# Métricas Prometheus (F13)

> Última revisión: 2026-12-12.
> Endpoint: `GET /metrics` (deshabilitado por defecto).
> Implementación: `src/metrics.js` + `src/app.js`.

---

## 1. Qué expone

| Métrica | Tipo | Labels | Uso |
|---|---|---|---|
| `homeserver_http_requests_total` | counter | `method`, `route`, `status` | RPS, tasa de error |
| `homeserver_http_request_duration_seconds` | histogram | `method`, `route`, `status` | Latencia p50/p95/p99 |
| `homeserver_process_*` | gauges/counters | — | CPU, memoria, event loop, GC |

`route` usa el **patrón de Express** (`/c/:configId/manifest.json`,
`/catalog/:type/:id/:extra?.json`), nunca la URL real. Así la cardinalidad se
mantiene acotada y el `configId` no aparece en las métricas.

> Sin `METRICS_TOKEN`, `/metrics` responde `404`. Con token, exige
> `Authorization: Bearer <METRICS_TOKEN>`.

---

## 2. Activar

En `.env.unified`:

```dotenv
METRICS_TOKEN=<openssl rand -hex 32>
```

Reiniciar:

```bash
docker compose -f <compose> up -d stremio-unified
```

Probar:

```bash
TOKEN='<METRICS_TOKEN>'
curl -fsS -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3334/metrics | head
# sin token:
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3334/metrics   # 401
```

---

## 3. Grafana Cloud (plan gratis)

Grafana Cloud incluye Prometheus gestionado con scrape remoto.

1. Crear una cuenta en <https://grafana.com> (Free).
2. **Connections → Add new connection → Prometheus → Grafana Alloy** o usar
   **Integrations → Prometheus → scrape metrics**.
3. Configurar un scrape job:

   ```yaml
   scrape_configs:
     - job_name: homeserver
       scheme: https
       metrics_path: /metrics
       authorization:
         type: Bearer
         credentials: <METRICS_TOKEN>
       static_configs:
         - targets: ['<host>']
           labels:
             instance: homeserver
   ```

   - En la VPS, `<host>` es el nombre de Tailscale Funnel o el dominio.
   - En la PC, usar un túnel o exponer sólo para el scrape (no recomendado).

4. Verificar en **Explore**:

   ```promql
   sum(rate(homeserver_http_requests_total[5m]))
   histogram_quantile(0.95,
     sum(rate(homeserver_http_request_duration_seconds_bucket[5m])) by (le))
   sum(rate(homeserver_http_requests_total{status=~"5.."}[5m]))
     / sum(rate(homeserver_http_requests_total[5m]))
   ```

---

## 4. Alternativa self-hosted

Si preferís no depender de la nube, Prometheus + Grafana en la VPS consumen
~300–500 MB de RAM. Con 12 GB alcanza, pero el plan gratuito de Grafana Cloud
evita ese consumo.

```yaml
# prometheus.yml
scrape_configs:
  - job_name: homeserver
    static_configs:
      - targets: ['127.0.0.1:3334']
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/metrics-token
```

---

## 5. Alertas sugeridas

| Alerta | Expresión | Para |
|---|---|---|
| Error rate alto | `rate(...{status=~"5.."}[5m]) / rate(...[5m]) > 0.05` | 5 min |
| Latencia p95 alta | `histogram_quantile(0.95, ...) > 2` | 5 min |
| Sin tráfico | `sum(rate(...[10m])) == 0` | 15 min |
| Memoria alta | `homeserver_process_resident_memory_bytes > 400e6` | 10 min |

Las alertas de disponibilidad reales siguen en Healthchecks.io
(`docs/12-Monitoreo-Externo.md`); Prometheus aporta el detalle.

---

## 6. Seguridad

- `METRICS_TOKEN` es un secreto: no va al repo; rotarlo como cualquier otro
  (`docs/runbooks/secret-rotation.md`).
- No exponer `/metrics` sin token aunque el host esté detrás de un túnel.
- No agregar labels con `configId`, token, email ni IP.
- El rate limit global aplica a `/metrics`; el scrape cada 30–60 s no lo agota.

---

## 7. Checklist

- [ ] Generar `METRICS_TOKEN` y agregarlo a `.env.unified`.
- [ ] Reiniciar el addon y confirmar `200` con Bearer / `401` sin token.
- [ ] Configurar el scrape en Grafana Cloud.
- [ ] Importar/crear el dashboard de overview.
- [ ] Crear alertas de error rate y latencia.
- [ ] Documentar la URL del dashboard.
