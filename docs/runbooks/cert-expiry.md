# Runbook — Certificado vencido o por vencer

> Síntoma: Stremio deja de cargar el addon; el navegador muestra
> `NET::ERR_CERT_DATE_INVALID`; el check externo falla con error TLS.

## 1. Ver el certificado actual

```bash
# Fecha de expiración y SAN (nombres cubiertos)
openssl s_client -connect <host>:443 -servername <host> </dev/null 2>/dev/null \
  | openssl x509 -noout -dates -subject -ext subjectAltName
```

Interpretación:

| Resultado | Causa probable | Acción |
|---|---|---|
| `notAfter` pasado | Certificado vencido | Renovar (secciones 2–4) |
| `notAfter` futuro y error TLS | Reloj del cliente o cadena incompleta | Revisar fullchain |
| SAN no incluye `<host>` | Certificado de otro dominio/IP | Emitir uno correcto |
| Sin error y sigue fallando | DNS/proxy delante | Revisar túnel/proxy |

## 2. PC actual — `*.my.local-ip.co` (vence 2026-12-22)

El certificado wildcard de `local-ip.co` se descarga, no se renueva por ACME.
Renovar con:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-local-https.ps1 -Force
```

El script:

1. descarga `server.pem` + `chain.pem` desde `local-ip.co`;
2. arma `data/unified/certs/fullchain.pem`;
3. deja `HTTPS_PORT`, `TLS_CERT`, `TLS_KEY` y `PUBLIC_HTTPS_URL` en `.env.unified`;
4. reinicia el addon.

Verificar:

```powershell
openssl x509 -in data\unified\certs\server.pem -noout -dates -ext subjectAltName
```

Después de renovar, el certificado en **la TV** puede seguir cacheado. Reiniciar
Stremio o reinstalar el addon fuerza una nueva validación.

> **Limitación de seguridad:** la clave privada de `local-ip.co` es pública
> (cualquiera la descarga). Sirve para evitar el error de HTTPS en la LAN, no
> para exponer el addon a Internet. Para eso usar Tailscale Funnel o Caddy con
> ACME.

## 3. VPS Oracle — Tailscale Funnel

Tailscale emite y renueva el certificado automáticamente. Si falla:

```bash
tailscale status
tailscale cert <host>.<tailnet>.ts.net   # fuerza la emisión
sudo tailscale funnel --bg 3334
tailscale funnel status
```

En el panel de Tailscale verificar:

- **DNS → HTTPS Certificates** habilitado;
- el nodo no expiró (o `tailscale up --auth-key ...`);
- Funnel habilitado para el nodo.

El certificado se renueva solo; no hay cron que mantener. Si
`tailscale cert` falla por rate limit, esperar y reintentar.

## 4. Alternativa — Caddy + sslip.io

Caddy renueva por ACME. Verificar:

```bash
docker logs --tail 100 caddy | grep -Ei 'certificate|acme|error'
curl -I https://<ip-con-guiones>.sslip.io
```

Si ACME falla:

- puerto 80/443 abiertos en la security list de Oracle **y** en `ufw`;
- el nombre resuelve a la IP correcta (`nslookup`);
- no hay otro proxy ocupando el 443.

## 5. Confirmar recuperación

```bash
curl -fsS https://<host>/health/ready
curl -fsS https://<host>/c/<configId>/manifest.json | head
```

- El check externo vuelve a **up**.
- Stremio carga catálogos sin reinstalar.
- Anotar la nueva fecha de expiración y programar la revisión (F09/F10 ya
  incluyen alertas de caída, que también detectan TLS vencido).

## 6. Prevención

- Renovar `local-ip.co` **antes** del 22/12 de cada año (o migrar a Funnel).
- Mantener activo el check externo: un TLS vencido se ve como caída.
- En la VPS, no desactivar HTTPS Certificates en Tailscale.
- Guardar en el calendario la fecha de `notAfter`.
