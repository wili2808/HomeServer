# Seguridad

> Postura actual, no aspiracional. Para hallazgos históricos ver
> [`archive/09-Auditoria.md`](archive/09-Auditoria.md) y
> [`archive/10-Auditoria-2026-11-19.md`](archive/10-Auditoria-2026-11-19.md).

## Principios

- El servidor vive en la **LAN**; no se abre ningún puerto en el router.
- Los secretos viven en `.env`, `.env.unified` y `.env.backup`, **nunca** en Git.
- El addon se puede exponer a Internet solo por un túnel con TLS (Tailscale Funnel o Caddy).

## Qué ya está implementado

| Control | Detalle |
|---------|---------|
| **Config cifrada** | `configId` de 128 bits + AES-256-GCM en PostgreSQL; los secretos no viajan en la URL |
| **Acciones firmadas** | HMAC-SHA256 con `ACTION_SECRET` y TTL de 7 días |
| **Panel protegido** | `CONFIGURE_TOKEN` por header, cookie `HttpOnly` o `?token=` con rate limit propio |
| **SSRF** | Las URLs de backends solo se aceptan con `ALLOW_BACKEND_OVERRIDE=true` (default `false`) |
| **Headers** | Helmet + CSP `default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'` |
| **Rate limit** | Global, `/configure`, `/auth/*` y `/api/*` con límites separados |
| **Body limit** | 256 kb; JSON inválido → 400, payload grande → 413 |
| **Errores** | 500 genérico sin stack ni detalles internos |
| **Secretos en Git** | `.gitignore` + `.dockerignore` + `gitleaks` sin hallazgos tras limpiar el historial |
| **Contenedor** | Node 22 Alpine, non-root, `read_only`, `cap_drop: ALL`, `no-new-privileges` |
| **Rotación** | `CONFIG_ENCRYPTION_KEY` se puede rotar re-cifrando sin cambiar los `configId` |

## Reglas operativas

1. **Nunca** versionar `.env`, `.env.unified`, `.env.backup`, `CuentaPass.md`,
   `addonsConfigs.md`, claves SSH ni certificados `*.pem` / `*.key`.
2. Cambiar la contraseña por defecto de Portainer en el primer inicio.
3. Mantener `TRUST_PROXY=0` salvo que haya un proxy de confianza delante.
4. Rotar credenciales si alguna vez se pegó un token en un issue, chat o log.
5. Revisar `docs/runbooks/secret-rotation.md` antes de rotar claves.
6. El acceso de administración (Portainer `:9000`, Homepage `:3000`, Uptime Kuma `:3001`)
   queda en `localhost` o detrás de firewall.

## Riesgos abiertos

| Riesgo | Estado | Mitigación |
|--------|--------|------------|
| Cert `local-ip.co` vence 2026-12-22 | 🔴 Abierto | Migrar a Oracle + Tailscale Funnel |
| CI de GitHub bloqueado por billing | 🟡 Abierto | `scripts/ci-local.ps1` mientras tanto |
| `/configure` con token compartido (sin login propio) | 🟡 Aceptado en LAN | F11 (`config-panel-auth`) antes de exponer a Internet |
| Tokens en `localStorage` del panel | 🟡 Aceptado en LAN | F11 elimina esa dependencia |
| Cobertura de tests 71,36 % | 🟡 Abierto | Subir a ≥ 80 % |

## Acceso remoto

- **Hoy:** solo LAN + HTTPS local mientras dure el certificado.
- **Objetivo:** Tailscale Funnel (TLS automático, sin abrir puertos) o Caddy + `sslip.io`.
- **Cloudflare Tunnel:** queda como alternativa solo si se compra un dominio.
