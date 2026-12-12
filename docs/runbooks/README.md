# Runbooks operativos

Procedimientos paso a paso para incidentes y tareas de mantenimiento. Están
pensados para seguirlos bajo presión, con comandos exactos.

| Runbook | Cuándo usarlo |
|---|---|
| [`addon-down.md`](addon-down.md) | El addon no responde o el check externo marca down |
| [`high-latency.md`](high-latency.md) | Responde lento o p95 > objetivo |
| [`trakt-rate-limit.md`](trakt-rate-limit.md) | Catálogos vacíos, 429 de Trakt |
| [`cert-expiry.md`](cert-expiry.md) | Certificado TLS vencido o por vencer |
| [`backup-restore.md`](backup-restore.md) | Restaurar datos tras corrupción/pérdida |
| [`config-revocation.md`](config-revocation.md) | Revocar un dispositivo o configId |
| [`secret-rotation.md`](secret-rotation.md) | Rotar claves y tokens |

## Convenciones

- `<compose>` = `compose/docker-compose.yml` en la PC, `compose/vps.yml` en la VPS.
- `<host>` = dominio/Tailscale del addon.
- `<configId>` = ID de 32 hex que usa Stremio (`/c/<configId>/...`).
- Los comandos en la PC se ejecutan en WSL (`wsl -e bash -lc '...'`) o en
  PowerShell con `wsl docker ...`.

## Documentación relacionada

- Backups: [`../04-Backups.md`](../04-Backups.md)
- Monitoreo: [`../12-Monitoreo-Externo.md`](../12-Monitoreo-Externo.md)
- Migración Oracle: [`../11-Guia-Oracle-Cloud.md`](../11-Guia-Oracle-Cloud.md)
- Guía operativa general: [`../08-Guia-Server.md`](../08-Guia-Server.md)
