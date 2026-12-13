# 02 — Anexo: Despliegue y publicación

> **Este documento no lleva checklists ni estado.** Responde a **dónde** corre el
> addon y **cómo** se termina el TLS.
>
> - Estado y backlog: [`../00-ESTADO-PROYECTO.md`](../00-ESTADO-PROYECTO.md)
> - Fases de producto: [`../00-Roadmap.md`](../00-Roadmap.md)
> - Tareas por feature: [`03-FEATURE-BREAKDOWN.md`](03-FEATURE-BREAKDOWN.md)
> - Bitácora de ejecución: [`07-EXECUTION-TRACKER.md`](07-EXECUTION-TRACKER.md)

---

## 1. Restricciones que mandan

| Restricción | Consecuencia |
|-------------|--------------|
| Stremio solo acepta HTTP en `localhost` | Cualquier otro host necesita **HTTPS válido** |
| El certificado `*.my.local-ip.co` vence el **2026-12-22** y no se renueva | Hay que migrar antes de esa fecha |
| La IP de WSL2 cambia al reiniciar | `portproxy` debe ser automático (`auto-portproxy.ps1`) |
| La PC no está 24/7 | Para independencia real hace falta una VPS |
| No hay dominio propio | Tailscale Funnel o `sslip.io` evitan comprarlo |

---

## 2. Opciones de publicación

| Opción | Coste | Privacidad | TV sin apps | PC 24/7 | Esfuerzo | Cuándo |
|--------|-------|------------|-------------|---------|----------|--------|
| **A. LAN + `local-ip.co`** | 0 € | 🟢 LAN | ✅ | Sí | — | Solo hasta el 22/12 |
| **B. Oracle + Tailscale Funnel** | 0 € | 🟢 tailnet/público | ✅ | **No** | Medio | **Recomendado** |
| **C. Caddy + `sslip.io`** | 0 € | 🟡 público | ✅ | Sí | Medio | Sin VPS, pero depende de la PC |
| **D. Cloudflare Tunnel + dominio** | ~10 €/año | 🟡 CF ve metadata | ✅ | Sí | Medio | Si comprás dominio |
| **E. VPS paga (Hetzner/Contabo)** | 4–5 €/mes | 🟢 | ✅ | **No** | Medio | Si Oracle no da capacidad |

**Decisión vigente:** **ADR-006 — Oracle Always Free + Tailscale Funnel.**
Guía paso a paso: [`../11-Guia-Oracle-Cloud.md`](../11-Guia-Oracle-Cloud.md).

---

## 3. Arquitectura por opción

### A. LAN actual (temporal)

```text
TV / PC (Stremio)
      │ HTTPS (cert *.my.local-ip.co:3443)
      ▼
Windows 11 + WSL2
  stremio-unified :3334 / :3443
  Comet :3336 · MediaFusion :3337 · AIOStreams :3338
  AIOMetadata :3232 · unified-db · Redis
```

### B. Oracle Always Free + Tailscale Funnel (recomendado)

```text
TV / PC (Stremio)
      │ HTTPS (Tailscale Funnel, cert automático)
      ▼
VPS Oracle ARM (Ubuntu 24.04)
  Tailscale Funnel :443 → 127.0.0.1:3334
  stremio-unified :3334
  unified-db (Postgres) · Redis
  Comet / MediaFusion / AIOStreams (misma red Docker)
```

Características:

- El contenedor **no** levanta HTTPS propio (`HTTPS_PORT` vacío).
- Solo publica `127.0.0.1:3334`; Funnel lo expone.
- `TRUST_PROXY=1` obligatorio por el proxy de Tailscale.
- Volúmenes `homeserver_*` creados a mano; datos migrados desde el backup.

### C. Caddy + `sslip.io` (sin VPS)

```text
TV / PC (Stremio)
      │ HTTPS (Caddy + Let's Encrypt, sslip.io)
      ▼
Windows 11 + WSL2
  Caddy :443 → stremio-unified :3334
  resto del stack en la misma red Docker
```

- `sslip.io` resuelve `192-168-100-13.sslip.io` → `192.168.100.13` sin DNS propio.
- Caddy obtiene el certificado y hace de reverse proxy.
- Sigue dependiendo de que la PC esté encendida.

### D. Cloudflare Tunnel + dominio

```text
TV / PC (Stremio)
      │ HTTPS (Cloudflare)
      ▼
cloudflared (túnel saliente) → stremio-unified :3334
```

- No se abre ningún puerto en el router.
- `/configure` puede protegerse con Cloudflare Access.
- Requiere dominio y cuenta de Cloudflare.

---

## 4. Qué cambia en el repo según la opción

| Opción | Compose | Variables clave | TLS | Puertos |
|--------|---------|-----------------|-----|---------|
| **A. LAN** | `compose/docker-compose.yml` | `PUBLIC_HTTPS_URL`, `TLS_CERT`, `TLS_KEY` | Cert local en el contenedor | `3334`, `3443` |
| **B. Oracle** | `compose/vps.yml` | `PUBLIC_URL`, `TRUST_PROXY=1`, `HTTPS_PORT=""` | Tailscale Funnel | Solo `127.0.0.1:3334` |
| **C. Caddy** | `compose/docker-compose.yml` + Caddy | `PUBLIC_URL`, `TRUST_PROXY=1` | Caddy + ACME | `80`, `443` |
| **D. Cloudflare** | `compose/docker-compose.yml` + `cloudflared` | `PUBLIC_URL`, `TRUST_PROXY=1` | Cloudflare | Ninguno público |

Archivos reales que ya existen:

- `compose/vps.yml` — stack mínimo para Oracle (media + metadata + unified).
- `compose/unified.yml` — addon con límites, healthcheck y hardening.
- `scripts/setup-local-https.ps1` — TLS local (temporal, hasta el 22/12).
- `scripts/auto-portproxy.ps1` — reglas LAN en Windows.

### Ejemplo de Caddyfile (alternativa C)

```caddy
192-168-100-13.sslip.io {
    encode zstd gzip
    reverse_proxy stremio-unified:3334

    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
        X-Content-Type-Options "nosniff"
        Referrer-Policy "no-referrer"
        -Server
    }
}
```

---

## 5. Criterio para elegir

1. **Si querés 24/7 sin depender de la PC:** opción **B** (Oracle + Funnel).
2. **Si no te dan la cuenta Oracle o la capacidad ARM:** opción **C** (Caddy + `sslip.io`).
3. **Si comprás dominio y querés WAF/Access:** opción **D**.
4. **Si Oracle no da capacidad y no querés esperar:** opción **E** (VPS paga).

---

## 6. Referencias

- [`../11-Guia-Oracle-Cloud.md`](../11-Guia-Oracle-Cloud.md) — migración completa.
- [`../04-Backups.md`](../04-Backups.md) — qué migrar y cómo restaurar.
- [`../12-Monitoreo-Externo.md`](../12-Monitoreo-Externo.md) — checks y alertas.
- [`../13-Metricas-Prometheus.md`](../13-Metricas-Prometheus.md) — scrape en la VPS.
- [`../runbooks/cert-expiry.md`](../runbooks/cert-expiry.md) — cert vencido o por vencer.
- [`../archive/09-Auditoria.md`](../archive/09-Auditoria.md) — opciones de nube evaluadas (histórico).
