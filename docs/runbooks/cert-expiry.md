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

## 2. PC actual — `*.my.local-ip.co` (vence 2026-12-22, **no renovable**)

`local-ip.co` publica **un único certificado wildcard compartido** (GlobalSign)
para todos sus usuarios. El 2026-12-13 se verificó que el archivo servido en
`https://local-ip.co/cert/server.pem` sigue siendo el mismo con
`notAfter=Dec 22 15:16:31 2026 GMT`: **todavía no hay reemplazo**, así que
volver a correr el script no extiende la fecha.

Comprobar el estado real antes de cualquier acción:

```bash
curl -s https://local-ip.co/cert/server.pem \
  | openssl x509 -noout -enddate
```

| Resultado | Acción |
|---|---|
| Misma fecha (2026-12-22) | No hay nada que renovar: planificar la salida (sección 3/4) |
| Fecha futura nueva | Correr `scripts/setup-local-https.ps1 -Force` (descarga, arma `fullchain.pem`, actualiza `.env.unified`, reinicia) y reiniciar Stremio en la TV |

> **Limitación de seguridad:** la clave privada de `local-ip.co` es pública
> (cualquiera la descarga). Sirve para evitar el error de HTTPS en la LAN, no
> para exponer el addon a Internet. Para eso usar Tailscale Funnel o Caddy con
> ACME.

Si el certificado vence sin reemplazo, el addon sigue funcionando **sólo por
HTTP en la LAN** (`http://<ip>:3334`) en clientes que lo permitan; la TV y el
acceso remoto quedan sin servicio hasta migrar a Funnel/sslip.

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

- El cert de `local-ip.co` **no se puede renovar** con el script: es uno
  compartido y depende del emisor. Revisar `notAfter` del archivo remoto cada
  tanto; si cambia, volver a ejecutar `scripts/setup-local-https.ps1 -Force`.
- Mantener activo el check externo: un TLS vencido se ve como caída.
- En la VPS, no desactivar HTTPS Certificates en Tailscale.
- Guardar en el calendario la fecha de `notAfter`.
