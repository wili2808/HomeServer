# Monitoreo externo y alertas (F10)

> Última revisión: 2026-12-12.
> Objetivo: detectar caídas del addon cuando el propio servidor no puede avisar.
> Implementación: Healthchecks.io (o compatible) + heartbeat interno + runbooks.

---

## 1. Por qué externo

Uptime Kuma corre **dentro** del HomeServer. Si se cae la PC/VPS, el contenedor
de monitoreo también se cae y no puede enviar la alerta. El monitoreo externo
vive en otro proveedor y consulta el addon desde afuera.

```text
Healthchecks.io / UptimeRobot
        │  HTTPS cada 1-5 min
        ▼
https://<host>/health/ready
        │
        ├── 200 → todo bien
        └── timeout / 5xx → alerta Telegram/email
```

El **heartbeat** es el flujo inverso: el addon hace un GET a Healthchecks.io
cada 5 minutos. Si Healthchecks deja de recibirlo, dispara una alerta
("dead man's switch"). Sirve incluso si el addon está vivo pero colgado.

| Método | Detecta | Requiere |
|---|---|---|
| Check HTTP externo | VPS caída, DNS/TLS, addon sin respuesta | URL pública |
| Heartbeat interno | Proceso vivo pero colgado, event loop bloqueado | `HEALTHCHECKS_PING_URL` |
| Uptime Kuma interno | Estado de contenedores/backends en la LAN | PC/VPS encendida |

Usar **los tres**: el check externo y el heartbeat son la alerta real; Uptime
Kuma queda como dashboard de detalle.

---

## 2. Endpoints a monitorear

| Endpoint | Frecuencia | Esperado | Uso |
|---|---|---|---|
| `/health/live` | 60 s | `200` | Proceso vivo |
| `/health/ready` | 60 s | `200` | DB/Redis/backends listos |
| `/c/<configId>/manifest.json` | 5 min | `200` + JSON | Config cifrada descifrable |
| `/configure` | 5 min | `401` sin token | Auth del panel activa |

> No monitorear `/stream/...` con un ID real: depende de Real-Debrid y de
> scrapers externos, y genera falsos positivos. El manifiesto es suficiente
> para validar la cadena config → DB → cifrado.

---

## 3. Healthchecks.io (recomendado)

Plan gratis: 20 checks, 3 meses de historial, alertas por email/Telegram/webhook.

### 3.1 Crear el check HTTP

1. Entrar a <https://healthchecks.io> y crear una cuenta.
2. **Add Check**:
   - Name: `HomeServer addon`
   - Period: `5 minutes`
   - Grace: `5 minutes`
   - URL: `https://<host>/health/ready`
   - Method: `GET`
   - Expected status: `200`
3. Copiar la **Ping URL** (`https://hc-ping.com/<uuid>`).

### 3.2 Integración con Telegram

1. Crear un bot con [@BotFather](https://t.me/BotFather) y copiar el token.
2. Obtener el `chat_id` (con `@userinfobot` o la API `getUpdates`).
3. En Healthchecks: **Integrations → Add Integration → Telegram**, pegar token
   y chat id.
4. Asociar la integración al check.

### 3.3 Heartbeat desde el addon

Agregar a `.env.unified`:

```dotenv
HEALTHCHECKS_PING_URL=https://hc-ping.com/<uuid>
HEARTBEAT_INTERVAL_MS=300000
HEARTBEAT_TIMEOUT_MS=5000
```

Reiniciar:

```bash
docker compose restart stremio-unified
docker logs --tail 20 stremio-unified | grep HEARTBEAT
```

En Healthchecks, el check debe pasar a **up** en menos de 5 minutos. El job:

- hace un ping inmediato al arrancar;
- repite cada 5 minutos;
- no solapa pings si el anterior sigue en vuelo;
- loguea errores sin tumbar el proceso.

> Si `HEALTHCHECKS_PING_URL` está vacío, el job queda deshabilitado y no hace
> ninguna petición de red.

### 3.4 Alternativa: UptimeRobot / Better Stack

Si preferís un chequeo HTTP clásico:

- Monitor tipo HTTP(s).
- URL: `https://<host>/health/ready`.
- Intervalo: 5 minutos (plan gratis).
- Alerta: email + Telegram/webhook.
- Repetir para `/health/live` y el manifiesto.

---

## 4. SLO / SLI

Definir objetivos realistas para una VPS gratuita:

| SLI | Target | Cómo se mide |
|---|---|---|
| Disponibilidad del addon | **99.5%** mensual | Checks externos (5 min) |
| Latencia p95 de `/stream` | **< 2 s** | Logs/APM o prueba manual |
| Latencia p95 de `/meta` | **< 1.5 s** | Logs/APM |
| Tasa de error 5xx | **< 1%** | Logs del addon |
| Backup diario exitoso | **100%** | `journalctl -u homeserver-backup` |

99.5% mensual permite ~3.6 horas de indisponibilidad. Para 99.9% hacen falta
más réplicas y un proveedor con SLA; no es el objetivo de la capa gratuita.

---

## 5. Prueba de la alerta

### 5.1 Caída del addon

```bash
docker stop stremio-unified
# esperar 6-10 minutos (period + grace)
# verificar que llega la alerta
docker start stremio-unified
# verificar la alerta de recuperación
```

### 5.2 Heartbeat detenido

```bash
# En el .env.unified, apuntar a una URL inválida o vaciar la variable
# y reiniciar; Healthchecks debe marcar el check como "late" y luego "down".
```

### 5.3 Alta latencia

```bash
# Simular latencia en el host (requiere tc y NET_ADMIN):
sudo tc qdisc add dev eth0 root netem delay 3000ms
curl -w '%{time_total}\n' -o /dev/null -s https://<host>/health/ready
sudo tc qdisc del dev eth0 root
```

Registrar el resultado (fecha, alerta recibida sí/no, tiempo hasta la alerta).

---

## 5.4 Métricas Prometheus (opcional)

El addon expone `/metrics` protegido con `METRICS_TOKEN` (Bearer). Cubre RPS,
latencia y errores HTTP, además de métricas de proceso. Configuración y
dashboards: [`docs/13-Metricas-Prometheus.md`](13-Metricas-Prometheus.md).

| Capa | Herramienta | Qué aporta |
|---|---|---|
| Disponibilidad | Healthchecks.io | Alerta si el addon/VPS se cae |
| Detalle | Prometheus/Grafana Cloud | RPS, p95/p99, error rate, memoria |

---

## 6. Runbooks

- [`docs/runbooks/`](runbooks/README.md) — índice completo.
- [`docs/runbooks/addon-down.md`](runbooks/addon-down.md) — el addon no responde.
- [`docs/runbooks/high-latency.md`](runbooks/high-latency.md) — responde lento.
- [`docs/runbooks/trakt-rate-limit.md`](runbooks/trakt-rate-limit.md) — 429 de Trakt.
- [`docs/runbooks/cert-expiry.md`](runbooks/cert-expiry.md) — TLS vencido.
- [`docs/runbooks/backup-restore.md`](runbooks/backup-restore.md) — restaurar datos.
- [`docs/runbooks/config-revocation.md`](runbooks/config-revocation.md) — revocar dispositivo.
- [`docs/runbooks/secret-rotation.md`](runbooks/secret-rotation.md) — rotar claves.
- [`docs/04-Backups.md`](04-Backups.md) — backup/restore completo.

---

## 7. Variables de entorno

| Variable | Default | Descripción |
|---|---|---|
| `HEALTHCHECKS_PING_URL` | vacío | URL de ping; vacío = deshabilitado |
| `HEALTHCHECKS_IO_URL` | vacío | Alias compatible |
| `HEARTBEAT_INTERVAL_MS` | `300000` | Intervalo entre pings (10 s–24 h) |
| `HEARTBEAT_TIMEOUT_MS` | `5000` | Timeout de cada ping (1–60 s) |

---

## 8. Checklist de puesta en marcha

- [ ] Crear cuenta en Healthchecks.io.
- [ ] Crear check HTTP a `/health/ready` (5 min, grace 5 min).
- [ ] Configurar Telegram (bot + chat id).
- [ ] Asociar la integración al check.
- [ ] Definir `HEALTHCHECKS_PING_URL` y reiniciar el addon.
- [ ] Confirmar el primer heartbeat en el panel.
- [ ] Probar `docker stop stremio-unified` y recibir la alerta.
- [ ] Documentar la URL del panel y el `configId` de prueba.
- [ ] Programar la revisión mensual de backups (`verify-backup.sh --full`).
