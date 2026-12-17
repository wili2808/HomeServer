# 11 — Guía de migración a Oracle Cloud Always Free

> **Estado:** planificada, **no ejecutada**.
> **Última revisión:** 2026-12-12.
> **Objetivo:** mover el stack completo (addon unificado + AIOStreams + Comet + MediaFusion + AIOMetadata + PostgreSQL/Redis) a una VPS gratuita de Oracle Cloud, con HTTPS válido, sin dominio propio y sin depender de la PC de casa.
>
> **Resultado esperado:** Stremio sigue funcionando dentro y fuera de la LAN, con la PC apagada, usando una URL HTTPS estable y un costo inicial de **US$ 0**.

---

## 1. Resumen ejecutivo

La migración recomendada es:

| Decisión | Elección | Motivo |
|---|---|---|
| Proveedor | **Oracle Cloud Always Free** | VPS 24/7 sin costo, 2 OCPU ARM y 12 GB de RAM |
| Instancia | `VM.Standard.A1.Flex` (ARM Ampere) | Única forma de tener recursos suficientes gratis |
| Sistema | Ubuntu 24.04 LTS (aarch64) | Soporte ARM, Docker oficial y actualizaciones |
| Contenedores | Docker Engine + Compose plugin | Mismo modelo que ya usa el proyecto |
| HTTPS sin dominio | **Tailscale Funnel** (`*.ts.net`) | Certificado válido, URL estable, sin abrir puertos |
| Alternativa HTTPS | **Caddy + `sslip.io`** | Sin Tailscale, pero exige abrir 80/443 y la URL depende de la IP |
| Dominio | Diferido | Se puede agregar después (~US$ 10–15/año) sin rehacer el stack |

### Qué se migra

- `stremio-unified` (imagen construida en la VPS desde `.build/stremio-unified`).
- `unified-db` (PostgreSQL con las configuraciones cifradas; **crítico**).
- `aiostreams` + su volumen de datos.
- `comet` + `comet-db`.
- `mediafusion` + `mediafusion-worker` + `mediafusion-db` + `mediafusion-cache`.
- `aiometadata` + `aiometadata-redis` + su volumen de datos.

### Qué NO se migra (o es opcional)

- Portainer, Homepage, Uptime Kuma, Watchtower y Caddy.
  No son necesarios para servir el addon y suman RAM/superficie de ataque.
  Si se quieren conservar, se pueden agregar después como servicios internos.
- Certificados locales de `local-ip.co`: en la VPS el TLS lo termina Tailscale.
- El video **no pasa por la VPS**: Real-Debrid entrega el stream directo al cliente.
  La VPS sólo sirve JSON (manifiestos, catálogos, metadata y listas de streams).

### Costos

| Ítem | Costo |
|---|---|
| Oracle Cloud Always Free | **US$ 0** |
| Tailscale Funnel | **US$ 0** |
| Dominio | Opcional, ~US$ 10–15/año |
| PC encendida 24/7 | Ya no hace falta |
| Backups externos | US$ 0 con Backblaze B2 (10 GB gratis) o almacenamiento gratuito de Oracle |

> **Advertencia:** Oracle puede cambiar los límites de Always Free. Antes de crear
> recursos, verificá en la consola la disponibilidad de `VM.Standard.A1.Flex` y
> las cuotas vigentes. Esta guía asume **2 OCPU / 12 GB / 200 GB de bloque /
> ~10 TB de egreso**, vigente a diciembre de 2026.

---

## 2. Arquitectura objetivo

```text
Stremio (TV / PC / móvil)
        │  HTTPS (JSON)
        ▼
https://homeserver-oracle.<tailnet>.ts.net   ← Tailscale Funnel (gratis)
        │  túnel saliente, sin abrir puertos
        ▼
VPS Oracle — Ubuntu 24.04 ARM, 2 OCPU / 12 GB
Docker Compose (red homeserver)
├── stremio-unified        :3334  ← único servicio publicado (127.0.0.1)
├── unified-db             PostgreSQL 17
├── aiostreams
├── comet                 + comet-db
├── mediafusion           + mediafusion-worker + mediafusion-db + redis
└── aiometadata           + redis
```

Flujo de una petición:

1. Stremio pide `https://…/c/<configId>/stream/…`.
2. Tailscale Funnel entrega la petición a `127.0.0.1:3334`.
3. `stremio-unified` descifra la config desde `unified-db`, consulta
   AIOStreams/Comet/MediaFusion por la red Docker y devuelve la lista.
4. El cliente reproduce directamente desde Real-Debrid; la VPS no retransmite video.

---

## 3. Requisitos previos

### 3.1 Cuenta y verificación

- Cuenta de Oracle Cloud (nueva o existente).
- **Tarjeta de crédito o débito** para verificar identidad. Oracle hace una
  autorización temporal (a veces US$ 1) que se libera; el plan Always Free no cobra.
- Elegir **región “home”**: no se puede cambiar después. Para Argentina se
  recomienda **São Paulo (`sa-saopaulo-1`)** por latencia.
- No hace falta pasar a “Pay As You Go” para esta guía. Si se pasa, los recursos
  Always Free siguen siendo gratuitos, pero hay que vigilar que no se creen
  recursos fuera de la capa gratuita.

### 3.2 Accesos y archivos

- Par de claves SSH (se genera en el paso 4.1).
- Repositorio `https://github.com/wili2808/HomeServer` (público).
- Copia segura de los tres archivos de entorno actuales:
  - `.env`
  - `.env.unified`
  - `compose/.env`
- **`CONFIG_ENCRYPTION_KEY`** actual (64 hex). Sin esta clave, las configuraciones
  cifradas de `unified-db` no se pueden descifrar.
- Backups recientes de `unified-db` y del volumen de AIOStreams.

> **Regla de oro:** la clave de cifrado y el dump de `unified-db` viajan juntos.
> Si se migra la base pero no la clave (o al revés), los `configId` existentes
> dejan de funcionar y hay que reconfigurar Stremio desde cero.

### 3.3 Verificación de imágenes ARM64

Se verificó con `docker manifest inspect` que las imágenes principales publican
`linux/arm64`:

| Imagen | amd64 | arm64 | Notas |
|---|---|---|---|
| `ghcr.io/g0ldyy/comet:latest` | ✅ | ✅ | Python; workers ajustables |
| `mhdzumair/mediafusion:6.0.0-beta.25` | ✅ | ✅ | Imagen fijada por versión |
| `ghcr.io/cedya77/aiometadata:latest` | ✅ | ✅ | Node/Redis |
| `ghcr.io/viren070/aiostreams:latest` | ✅ | ✅ | Node |
| `postgres:17-alpine` | ✅ | ✅ | Oficial multi-arquitectura |
| `redis:7-alpine` / `redis:8-alpine` | ✅ | ✅ | Oficial multi-arquitectura |
| `node:22-alpine` | ✅ | ✅ | Base del Dockerfile del addon |
| `homeserver-stremio-unified:local` | — | ✅ | Se compila en la VPS |

Para re-verificar en cualquier momento:

```bash
docker manifest inspect ghcr.io/g0ldyy/comet:latest \
  | grep -E '"architecture"|"variant"' | sort -u
```

**Build del addon para ARM64 ya validado (2026-12-13).** No alcanza con que
`node:22-alpine` exista: hay que comprobar que el `Dockerfile` construye y que
el proceso arranca. Se ejecutó con emulación QEMU:

```bash
docker run --privileged --rm tonistiigi/binfmt --install arm64
cd .build/stremio-unified
docker buildx build --platform linux/arm64 \
  -t homeserver-stremio-unified:arm64-test --load .
docker run -d --name unified-arm64-test -e PORT=3399 -p 3399:3399 \
  homeserver-stremio-unified:arm64-test
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3399/health/ready
```

Resultado: build en **37 s** y `/health/live` + `/health/ready` → **200**. Las
dependencias son JavaScript puro (sin módulos nativos), así que en la VPS
(ARM nativo, sin QEMU) va a construir igual o más rápido.

> **Riesgo residual:** que la imagen exista para ARM64 no garantiza que todos
> sus scrapers funcionen igual desde una IP de datacenter. Comet/MediaFusion
> pueden recibir más bloqueos que desde una IP residencial. El plan B es
> desactivar el scraper problemático o reducir el stack a Comet + AIOStreams.

---

## 4. Paso a paso

### 4.1 Crear la cuenta y la instancia

1. Entrar a <https://cloud.oracle.com> y crear la cuenta.
2. Elegir **São Paulo** como región home.
3. Completar la verificación con tarjeta.
4. En la consola, ir a **Compute → Instances → Create instance**.
5. Configurar:

| Campo | Valor |
|---|---|
| Name | `homeserver-oracle` |
| Compartment | el root |
| Image | **Canonical Ubuntu 24.04** (aarch64) |
| Shape | **VM.Standard.A1.Flex** |
| OCPUs | **2** |
| Memory | **12 GB** |
| Boot volume | **100–150 GB** (el total gratis es 200 GB) |
| Public IPv4 | Asignar dirección pública |
| SSH keys | Pegar la clave pública del paso siguiente |
| Boot volume backup | Opcional; revisar si consume cuota |

6. Si aparece **“Out of capacity”**:
   - reintentar en otra availability domain;
   - intentar **1 OCPU / 6 GB** y redimensionar después;
   - reintentar en otro horario;
   - no crear una instancia AMD micro: no alcanza para este stack.

#### Generar la clave SSH en Windows

```powershell
ssh-keygen -t ed25519 -C "oracle-homeserver" -f "$env:USERPROFILE\.ssh\oracle_homeserver"
Get-Content "$env:USERPROFILE\.ssh\oracle_homeserver.pub"
```

Pegar el contenido de `.pub` en Oracle. Restringir permisos de la clave privada:

```powershell
icacls "$env:USERPROFILE\.ssh\oracle_homeserver" /inheritance:r /grant:r "$env:USERNAME:R"
```

### 4.2 Red y firewall (VCN)

Con la VCN por defecto alcanza. En **Networking → Virtual Cloud Networks →
Security Lists → Default Security List**, dejar:

| Dirección | Puerto | Origen | Uso |
|---|---|---|---|
| Ingress | TCP 22 | **tu IP pública /32** | SSH |
| Ingress | TCP 80 | 0.0.0.0/0 | Sólo si usás Caddy + `sslip.io` |
| Ingress | TCP 443 | 0.0.0.0/0 | Sólo si usás Caddy + `sslip.io` |
| Egress | Todos | 0.0.0.0/0 | Descargas, APIs, Tailscale |

Con **Tailscale Funnel no hace falta abrir 80 ni 443**: el túnel es saliente.
Esto reduce la superficie de ataque y evita conflictos con Caddy.

> **No abras 3334, 9000, 3001 ni los puertos de las bases.** El addon se publica
> por Funnel y los backends quedan sólo en la red Docker.

### 4.3 Primer acceso y hardening

```bash
ssh -i ~/.ssh/oracle_homeserver ubuntu@<IP_PUBLICA>
```

En la VPS:

```bash
sudo apt update && sudo apt -y full-upgrade
sudo timedatectl set-timezone America/Argentina/Buenos_Aires
sudo hostnamectl set-hostname homeserver-oracle
sudo reboot
```

Volver a entrar y instalar lo básico:

```bash
sudo apt install -y ca-certificates curl gnupg git ufw unattended-upgrades
sudo dpkg-reconfigure --priority=low unattended-upgrades
```

Firewall del host (sólo SSH; Funnel no necesita ingress):

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw enable
sudo ufw status verbose
```

> Las imágenes Ubuntu de Oracle traen reglas propias de `iptables`. Si `ufw`
> entra en conflicto, la security list de Oracle sigue siendo la barrera
> principal. Verificá que el puerto 22 siga accesible antes de cerrar la sesión.

#### Swap (recomendado)

Con 12 GB no debería hacer falta, pero evita un OOM durante builds o picos de
scraping:

```bash
sudo fallocate -l 4G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swap.conf
sudo sysctl --system
free -h
```

### 4.4 Instalar Docker

```bash
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
  | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io \
  docker-buildx-plugin docker-compose-plugin

sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
newgrp docker
docker version
docker compose version
```

> Se requiere **Docker Compose ≥ 2.24** para las etiquetas `!override` / `!reset`
> del anexo. La versión actual del plugin es muy superior.

### 4.5 Clonar el repositorio y copiar secretos

```bash
git clone https://github.com/wili2808/HomeServer.git ~/homeserver
cd ~/homeserver
```

Desde Windows, copiar los entornos (no están en Git):

```powershell
scp -i "$env:USERPROFILE\.ssh\oracle_homeserver" `
  .env .env.unified `
  ubuntu@<IP_PUBLICA>:~/homeserver/

scp -i "$env:USERPROFILE\.ssh\oracle_homeserver" `
  compose\.env `
  ubuntu@<IP_PUBLICA>:~/homeserver/compose/.env
```

En la VPS, restringir permisos:

```bash
chmod 600 ~/homeserver/.env ~/homeserver/.env.unified ~/homeserver/compose/.env
```

Verificar que `CONFIG_ENCRYPTION_KEY` esté presente y tenga 64 hex:

```bash
grep -E '^(CONFIG_ENCRYPTION_KEY|ACTION_SECRET)=' ~/homeserver/.env.unified
```

### 4.6 Preparar red, volúmenes y compose del VPS

```bash
cd ~/homeserver
docker network create homeserver
docker volume create homeserver_comet-db-data
docker volume create homeserver_mediafusion-db-data
```

El archivo `compose/vps.yml` **ya está versionado** (ver Anexo A), así que el
`git clone` lo trae. Este archivo:

- incluye sólo `media.yml`, `metadata.yml` y `unified.yml`;
- publica el addon únicamente en `127.0.0.1:3334`;
- desactiva el HTTPS local del addon (Tailscale termina el TLS);
- apunta `BASE_URL`, `HOST_URL` y `HOST_NAME` a la URL pública;
- elimina los puertos publicados de Comet, AIOStreams, MediaFusion y AIOMetadata.

Agregar `PUBLIC_URL` a `compose/.env` para que Compose la interpole:

```bash
cd ~/homeserver
echo 'PUBLIC_URL=https://homeserver-oracle.<tailnet>.ts.net' >> compose/.env
```

> La URL exacta se conoce recién después de instalar Tailscale (paso 4.9).
> Se puede completar antes con el nombre de tailnet real o volver a este paso.

Validar la configuración sin levantar nada:

```bash
docker compose -f compose/vps.yml config >/dev/null && echo "compose OK"
```

### 4.7 Migrar los datos

La migración mínima indispensable es:

1. `unified-db` (configuraciones cifradas).
2. Volumen `compose_aiostreams-data` (config/users de AIOStreams).
3. Volumen `compose_aiometadata-data` (SQLite/cachés de AIOMetadata; opcional pero recomendado).

Comet y MediaFusion pueden arrancar con bases vacías: son cachés y se repueblan.
Si se quiere conservar su historial, migrar también sus dumps.

#### 4.7.1 Dump en la PC actual

En Windows/WSL, crear la carpeta y volcar en formato custom:

```powershell
New-Item -ItemType Directory -Force D:\HomeServer\backups\migration | Out-Null

wsl docker exec unified-db pg_dump -U unified -d unified -Fc -f /tmp/unified.dump
wsl docker cp unified-db:/tmp/unified.dump /mnt/d/HomeServer/backups/migration/unified.dump

wsl docker exec comet-db pg_dump -U comet -d comet -Fc -f /tmp/comet.dump
wsl docker cp comet-db:/tmp/comet.dump /mnt/d/HomeServer/backups/migration/comet.dump

wsl docker exec mediafusion-db pg_dump -U mediafusion -d mediafusion -Fc -f /tmp/mediafusion.dump
wsl docker cp mediafusion-db:/tmp/mediafusion.dump /mnt/d/HomeServer/backups/migration/mediafusion.dump
```

Volúmenes:

```powershell
wsl docker run --rm `
  -v compose_aiostreams-data:/data `
  -v /mnt/d/HomeServer/backups/migration:/backup `
  alpine tar czf /backup/aiostreams-data.tar.gz -C /data .

wsl docker run --rm `
  -v compose_aiometadata-data:/data `
  -v /mnt/d/HomeServer/backups/migration:/backup `
  alpine tar czf /backup/aiometadata-data.tar.gz -C /data .
```

> Verificar los nombres reales con `wsl docker volume ls`. Si el proyecto se llama
> distinto, el volumen puede ser `homeserver_aiostreams-data` en vez de
> `compose_aiostreams-data`.

#### 4.7.2 Transferir a la VPS

```powershell
scp -i "$env:USERPROFILE\.ssh\oracle_homeserver" `
  D:\HomeServer\backups\migration\* `
  ubuntu@<IP_PUBLICA>:~/migration/
```

```bash
mkdir -p ~/migration
ls -lh ~/migration
```

#### 4.7.3 Restaurar en la VPS

Levantar sólo las bases primero:

```bash
cd ~/homeserver
docker compose -f compose/vps.yml up -d unified-db comet-db mediafusion-db
docker compose -f compose/vps.yml ps
```

Restaurar PostgreSQL:

```bash
docker cp ~/migration/unified.dump unified-db:/tmp/unified.dump
docker exec unified-db pg_restore -U unified -d unified \
  --no-owner --no-acl --clean --if-exists /tmp/unified.dump

docker cp ~/migration/comet.dump comet-db:/tmp/comet.dump
docker exec comet-db pg_restore -U comet -d comet \
  --no-owner --no-acl --clean --if-exists /tmp/comet.dump

docker cp ~/migration/mediafusion.dump mediafusion-db:/tmp/mediafusion.dump
docker exec mediafusion-db pg_restore -U mediafusion -d mediafusion \
  --no-owner --no-acl --clean --if-exists /tmp/mediafusion.dump
```

Restaurar volúmenes:

```bash
docker volume create compose_aiostreams-data
docker run --rm -v compose_aiostreams-data:/data \
  -v ~/migration:/backup alpine \
  sh -c "cd /data && tar xzf /backup/aiostreams-data.tar.gz"

docker volume create compose_aiometadata-data
docker run --rm -v compose_aiometadata-data:/data \
  -v ~/migration:/backup alpine \
  sh -c "cd /data && tar xzf /backup/aiometadata-data.tar.gz"
```

Verificar que la config cifrada se pueda leer (debe devolver filas, sin JSON en claro):

```bash
docker exec unified-db psql -U unified -d unified \
  -c "SELECT count(*) AS configs, count(*) FILTER (WHERE revoked) AS revocadas FROM user_configs;"
```

### 4.8 Construir y arrancar el stack

```bash
cd ~/homeserver
docker compose -f compose/vps.yml build stremio-unified
docker compose -f compose/vps.yml up -d
docker compose -f compose/vps.yml ps
```

Esperar a que `unified-db` y `stremio-unified` estén `healthy`:

```bash
docker compose -f compose/vps.yml ps --format "table {{.Name}}\t{{.Status}}"
curl -fsS http://127.0.0.1:3334/health/live
curl -fsS http://127.0.0.1:3334/health/ready
curl -fsS http://127.0.0.1:3334/manifest.json | head
```

> Si el addon arranca antes que los backends, es normal ver errores transitorios.
> El healthcheck y los reintentos deberían estabilizarlo en menos de un minuto.

### 4.9 Tailscale Funnel (HTTPS sin dominio)

#### Instalar y conectar

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up --hostname=homeserver-oracle --ssh
tailscale status
```

#### Habilitar HTTPS y Funnel en el panel

En <https://login.tailscale.com/admin>:

1. **DNS → HTTPS Certificates → Enable**.
2. **Settings → Features → Funnel → Enable** (si la opción existe en tu tailnet).
3. **Machines → homeserver-oracle → … → Disable key expiry**.
   Sin esto, la URL deja de funcionar cuando expira la clave del nodo.

#### Publicar el addon

```bash
sudo tailscale funnel --bg 3334
tailscale funnel status
```

La salida debe mostrar algo como:

```text
# Funnel on:
#     - https://homeserver-oracle.<tailnet>.ts.net
https://homeserver-oracle.<tailnet>.ts.net:443 -> 127.0.0.1:3334
```

Probar desde la propia VPS y desde el celular con datos móviles:

```bash
curl -fsS https://homeserver-oracle.<tailnet>.ts.net/health/live
curl -fsS https://homeserver-oracle.<tailnet>.ts.net/health/ready
```

> **Funnel es público.** Cualquiera que conozca la URL puede llegar al addon.
> Por eso `/configure` y `/api/*` deben quedar protegidos con `CONFIGURE_TOKEN`
> (login del panel con sesión firmada desde F18, o `X-Configure-Token` para
> scripts). Las rutas del addon (`/c/<configId>/…`) son públicas por diseño,
> pero el `configId` es un secreto de 128 bits: no lo publiques.

### 4.10 Configuración final del addon

Editar `~/homeserver/.env.unified`:

```dotenv
PUBLIC_URL=https://homeserver-oracle.<tailnet>.ts.net
SERVER_URL=https://homeserver-oracle.<tailnet>.ts.net
TRUST_PROXY=1

# Tailscale termina el TLS: el addon no necesita HTTPS propio.
HTTPS_PORT=
TLS_CERT=
TLS_KEY=
PUBLIC_HTTPS_URL=

# Obligatorio al estar expuesto a Internet.
CONFIGURE_TOKEN=<token-largo-y-aleatorio>
# Recomendado: firma propia de la cookie de sesión del panel (openssl rand -hex 32).
SESSION_SECRET=<secreto-hmac-aleatorio>
```

> `TRUST_PROXY=1` es correcto **sólo** porque Tailscale está delante. No lo
> actives si algún día publicás el puerto 3334 directamente.

Reiniciar el addon:

```bash
cd ~/homeserver
docker compose -f compose/vps.yml up -d stremio-unified
docker logs --tail 50 stremio-unified
```

Verificar que la URL pública se use en el manifiesto y en `/api/server-info`:

```bash
curl -fsS https://homeserver-oracle.<tailnet>.ts.net/api/server-info | head
```

### 4.11 Reconfigurar Stremio

1. Abrir en el navegador:
   `https://homeserver-oracle.<tailnet>.ts.net/configure`
   e ingresar `<CONFIGURE_TOKEN>` en el formulario de login (o una vez
   `/configure?token=<CONFIGURE_TOKEN>`).
2. Revisar Trakt, claves de TMDB/Fanart/RPDB y catálogos.
3. Guardar. La página genera una URL nueva:
   `stremio://homeserver-oracle.<tailnet>.ts.net/c/<configId>/manifest.json`.
4. En Stremio, **desinstalar** el addon viejo e instalar el nuevo.
   - Si se migró `unified-db` y la `CONFIG_ENCRYPTION_KEY`, el `configId` se
     conserva (`b32747f90cf9f5a636a118560133fefb` en la instalación actual).
   - Si se empezó de cero, el `configId` cambia y hay que usar el nuevo enlace.
5. Repetir en cada dispositivo (TV, PC, móvil).

> Stremio guarda la URL completa del addon. Cambiar de host exige reinstalarlo
> aunque el `configId` sea el mismo.

### 4.12 Verificación de la migración

| # | Prueba | Comando / acción | Esperado |
|---|---|---|---|
| 1 | Salud interna | `curl 127.0.0.1:3334/health/live` | `200` |
| 2 | Salud pública | `curl https://…ts.net/health/ready` | `200` |
| 3 | Manifiesto | `curl https://…ts.net/c/<id>/manifest.json` | `200`, `com.homeserver.stremio` |
| 4 | Config cifrada | `GET /c/<id>/catalog/movie/...` | JSON con catálogo |
| 5 | Streams | Abrir una película en Stremio | Lista con enlaces Real-Debrid |
| 6 | Acciones Trakt | Marcar como visto | 200/302 sin error de firma |
| 7 | Fuera de casa | Celular con datos móviles | Misma URL responde |
| 8 | Reinicio | `sudo reboot`, esperar 2 min | Contenedores vuelven solos |
| 9 | PC apagada | Apagar la PC de casa | Stremio sigue funcionando |
| 10 | Logs limpios | `docker logs --tail 100 stremio-unified` | Sin errores TLS/DB |

Prueba de reinicio:

```bash
sudo reboot
# esperar y volver a entrar
docker ps --format "table {{.Names}}\t{{.Status}}"
tailscale funnel status
```

---

## 5. Alternativa sin Tailscale: Caddy + `sslip.io`

Usar esta opción si no se quiere depender de Tailscale o si más adelante se
quiere migrar a un dominio propio.

### 5.1 Cómo funciona

- `sslip.io` resuelve `<IP-con-guiones>.sslip.io` a la IP pública.
  Ejemplo: `203-0-113-10.sslip.io` → `203.0.113.10`.
- Caddy obtiene un certificado Let's Encrypt automático por HTTP-01.
- Hay que abrir 80 y 443 en la security list **y** en el firewall del host.

### 5.2 Cambios

1. Reservar una IP pública (o aceptar que la URL cambia si cambia la IP).
2. Security list: ingress 80 y 443 desde `0.0.0.0/0`.
3. Firewall del host:

   ```bash
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   ```

4. Agregar un Caddy dedicado al `compose/vps.yml`:

   ```yaml
   services:
     caddy:
       image: caddy:2-alpine
       container_name: caddy
       restart: unless-stopped
       ports:
         - "80:80"
         - "443:443"
       volumes:
         - ./Caddyfile.vps:/etc/caddy/Caddyfile:ro
         - caddy_data:/data
         - caddy_config:/config

   volumes:
     caddy_data:
     caddy_config:
   ```

5. Crear `compose/Caddyfile.vps`:

   ```caddyfile
   {$PUBLIC_HOSTNAME} {
       encode zstd gzip
       reverse_proxy stremio-unified:3334
   }
   ```

6. En `compose/.env`:

   ```dotenv
   PUBLIC_URL=https://203-0-113-10.sslip.io
   PUBLIC_HOSTNAME=203-0-113-10.sslip.io
   ```

7. Cambiar el puerto del addon en `compose/vps.yml` a `127.0.0.1:3334:3334`
   (Caddy lo alcanza por la red Docker; no hace falta publicarlo).

### 5.3 Comparación

| Criterio | Tailscale Funnel | Caddy + `sslip.io` |
|---|---|---|
| Costo | $0 | $0 |
| Puertos abiertos | Ninguno (saliente) | 80 y 443 |
| URL estable | Sí (nombre de tailnet) | Depende de la IP |
| Certificado | Tailscale/Let's Encrypt | Let's Encrypt |
| Dependencia | Tailscale | `sslip.io` + IP fija |
| Acceso desde TV sin app | Sí | Sí |
| Migrar a dominio propio | Fácil | Muy fácil (cambiar hostname) |
| Ideal para | Zero-config, cero ingress | Control total, sin Tailscale |

**Recomendación:** empezar con **Funnel**. Cuando se compre un dominio, migrar a
Caddy con ese dominio (o Cloudflare Tunnel) y retirar Funnel.

---

## 6. Backups y continuidad

La VPS es efímera: si se borra la instancia, se pierde todo lo que no esté
respaldado. Antes de apagar la PC, dejar funcionando un backup automático.

### 6.1 Qué respaldar

| Dato | Método | Frecuencia |
|---|---|---|
| `unified-db` | `pg_dump -Fc` | Diario |
| `comet-db`, `mediafusion-db` | `pg_dump -Fc` | Semanal (opcional) |
| `.env`, `.env.unified`, `compose/.env` | tar + cifrado | Diario |
| Volumen AIOStreams | tar | Semanal |
| Volumen AIOMetadata | tar | Semanal |
| Configuración de Tailscale | `tailscale status --json` | Al cambiar |

### 6.2 Destino

Opciones gratuitas:

- **Backblaze B2**: 10 GB gratis; suficiente para dumps comprimidos y retención corta.
- **Oracle Object Storage**: capa Always Free (verificar cuota vigente).
- **Restic + B2/rclone**: cifrado en cliente, deduplicación y retención.

> No guardar el backup sólo en la misma VPS. Si Oracle reclama la instancia o se
> borra el boot volume, el backup se pierde con ella.

### 6.3 Script mínimo (referencia)

El feature **F09** implementa el backup automático completo. Mientras tanto:

```bash
#!/usr/bin/env bash
set -euo pipefail
cd "$HOME/homeserver"
STAMP=$(date +%Y%m%d-%H%M%S)
OUT="$HOME/backups/$STAMP"
mkdir -p "$OUT"

docker exec unified-db pg_dump -U unified -d unified -Fc > "$OUT/unified.dump"
docker run --rm -v compose_aiostreams-data:/data -v "$OUT":/backup \
  alpine tar czf /backup/aiostreams-data.tar.gz -C /data .
tar czf "$OUT/env.tar.gz" .env .env.unified compose/.env

# Enviar a restic/B2:
# restic backup "$OUT"
# restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune

find "$HOME/backups" -maxdepth 1 -type d -mtime +7 -exec rm -rf {} +
```

Programar con `systemd` o `cron` a las 03:00. Probar el restore al menos una vez
al mes en una instancia de prueba.

### 6.4 Riesgo de reclamo de instancias inactivas

Oracle puede reclamar recursos Always Free que considera inactivos según su
política vigente. Un addon con poco tráfico puede entrar en esa categoría.
Mitigaciones:

- mantener un monitor externo que haga ping cada 5 minutos;
- ejecutar una tarea liviana periódica (por ejemplo, el backup diario);
- conservar backups fuera de Oracle;
- revisar el correo asociado a la cuenta por avisos de Oracle.

---

## 7. Operación y mantenimiento

### 7.1 Comandos diarios

```bash
cd ~/homeserver

# Estado
docker compose -f compose/vps.yml ps
tailscale funnel status

# Logs
docker logs -f --tail 100 stremio-unified

# Reiniciar el addon
docker compose -f compose/vps.yml restart stremio-unified

# Actualizar imágenes de backends (con cuidado)
docker compose -f compose/vps.yml pull
docker compose -f compose/vps.yml up -d

# Reconstruir el addon tras un cambio de código
git pull
docker compose -f compose/vps.yml build stremio-unified
docker compose -f compose/vps.yml up -d stremio-unified

# Espacio en disco
df -h
docker system df
```

### 7.2 Actualizaciones del sistema

```bash
sudo apt update && sudo apt -y upgrade
sudo reboot   # si hay kernel nuevo
```

### 7.3 Rotación de secretos

| Secreto | Impacto al rotarlo |
|---|---|
| `CONFIG_ENCRYPTION_KEY` | **No rotar sin migración**: invalida todas las configs |
| `ACTION_SECRET` | Invalida enlaces de acción viejos (se regeneran) |
| `CONFIGURE_TOKEN` | Hay que ingresar el token nuevo en `/configure` (o abrir `/configure?token=...`) |
| `SESSION_SECRET` | Invalida todas las sesiones del panel; los usuarios vuelven a ingresar el token |
| `UNIFIED_DB_PASSWORD` | Cambiar en Postgres y en `compose/.env` a la vez |
| Claves de Trakt/TMDB/Fanart/RPDB | Reconfigurar en `/configure` |
| `REAL_DEBRID_API_KEY` | Reiniciar Comet/MediaFusion/AIOStreams |

### 7.4 Presupuesto y límites

- No crear instancias fuera de `VM.Standard.A1.Flex`.
- No superar 200 GB de block storage.
- Vigilar el egreso (~10 TB/mes; el addon usa muy poco).
- Configurar una alerta de presupuesto en **Billing → Budgets** aunque el
  consumo esperado sea US$ 0.
- No usar “Upgrade to Pay As You Go” salvo que se entienda el riesgo de cobro.

---

## 8. Troubleshooting específico de Oracle

### 8.1 “Out of capacity” al crear la instancia

- Probar otra availability domain.
- Crear 1 OCPU / 6 GB y luego redimensionar a 2/12.
- Reintentar en horarios de menor demanda.
- No crear una AMD micro para este stack.

### 8.2 No puedo entrar por SSH

- Verificar que la security list permita TCP 22 desde tu IP actual.
- Verificar `ufw status` (no cerrar 22 antes de probar).
- Usar la consola serial de Oracle (**Instance → Console connection**) si es necesario.
- Confirmar que la clave privada tenga permisos restringidos en Windows.

### 8.3 `exec format error`

La imagen no tiene ARM64. Verificar con `docker manifest inspect` y buscar una
versión/tag multi-arquitectura. Comet, MediaFusion, AIOMetadata y AIOStreams
tienen ARM64; si un tag nuevo lo pierde, fijar el tag anterior.

### 8.4 El addon no arranca o se reinicia

```bash
docker logs --tail 200 stremio-unified
docker inspect stremio-unified --format '{{.State.Health.Status}}'
```

Causas típicas:

- `UNIFIED_DB_PASSWORD` no coincide con la base restaurada;
- `CONFIG_ENCRYPTION_KEY` ausente o distinta;
- `DATABASE_URL` mal formada;
- falta la red `homeserver` o un volumen externo.

### 8.5 Funnel no funciona

- `tailscale funnel status` debe mostrar la ruta a `127.0.0.1:3334`.
- Verificar que el addon escuche en `127.0.0.1:3334`:
  `ss -ltnp | grep 3334`.
- Habilitar HTTPS Certificates en el panel de Tailscale.
- Habilitar Funnel en Settings → Features.
- Revisar que la clave del nodo no haya expirado.
- Probar `curl http://127.0.0.1:3334/health/live` en la VPS.

### 8.6 La URL pública responde 502

- El addon no está escuchando en 3334.
- El contenedor está `unhealthy` por la base de datos.
- Tailscale Funnel apunta a un puerto incorrecto (`tailscale funnel --bg 3334`).
- Revisar `docker logs stremio-unified`.

### 8.7 Stremio dice “failed to fetch” al instalar

- Confirmar que la URL pública abre en el navegador del celular con datos móviles.
- Confirmar que el manifiesto responde 200:
  `curl -I https://…/c/<id>/manifest.json`.
- Revisar que `PUBLIC_URL` no tenga barra final.
- Reinstalar el addon después de cambiar `PUBLIC_URL`.

### 8.8 Los catálogos o streams fallan sólo desde la VPS

- Posible bloqueo de la IP de datacenter por parte de scrapers.
- Revisar logs de Comet/MediaFusion:
  `docker logs --tail 100 comet` / `docker logs --tail 100 mediafusion`.
- Desactivar el scraper problemático o reducir el stack a Comet + AIOStreams.
- Confirmar que `REAL_DEBRID_API_KEY` esté presente en `compose/.env`.

---

## 9. Checklist de ejecución

### Antes de crear la VPS

- [ ] Tener tarjeta para verificación de Oracle.
- [ ] Confirmar región São Paulo.
- [ ] Generar clave SSH.
- [ ] Guardar `CONFIG_ENCRYPTION_KEY` en un lugar seguro.
- [ ] Hacer un backup reciente de `unified-db` y de los volúmenes.
- [x] Verificar que las imágenes ARM64 sigan disponibles (addon construido y
      arrancado para `linux/arm64` el 2026-12-13).

### Durante la creación

- [ ] Crear VCN/security list (22 desde tu IP; 80/443 sólo si usás sslip).
- [ ] Crear `VM.Standard.A1.Flex` 2 OCPU / 12 GB / Ubuntu 24.04.
- [ ] Asignar IP pública.
- [ ] Instalar Docker + Compose.
- [ ] Crear red `homeserver` y volúmenes externos.
- [ ] Copiar `.env`, `.env.unified`, `compose/.env`.
- [ ] Revisar `compose/vps.yml` (ya versionado) y definir `PUBLIC_URL`.
- [ ] Restaurar `unified-db` y el volumen de AIOStreams.
- [ ] Construir y levantar el stack.
- [ ] Instalar Tailscale, habilitar HTTPS/Funnel, desactivar expiración de clave.
- [ ] Configurar `PUBLIC_URL`, `SERVER_URL`, `TRUST_PROXY=1`, `CONFIGURE_TOKEN` y `SESSION_SECRET`.
- [ ] Verificar salud, manifiesto, catálogo, stream y acciones.
- [ ] Correr `tests/load/smoke.js` contra la VPS (ver `tests/load/README.md`).
- [ ] Opcional: `mixed-load.js` con `VUS=10` para comparar con la PC.
- [ ] Reinstalar Stremio con la URL nueva.
- [ ] Probar desde datos móviles con la PC apagada.
- [ ] Programar backups automáticos.
- [ ] Documentar la URL y el `configId` en un lugar seguro.

### Rollback

La PC de casa se mantiene encendida y funcional hasta terminar la verificación.
Si algo falla:

1. Volver a instalar en Stremio la URL vieja (`https://192-168-100-13.my.local-ip.co:3443/c/<id>/manifest.json`).
2. Seguir usando la PC mientras se depura la VPS.
3. No borrar la instancia ni los volúmenes de Oracle hasta tener un backup verificado.

> El certificado `local-ip.co` vence el **2026-12-22**. El rollback a la PC sólo
> es viable hasta esa fecha salvo que se renueve el certificado.

---

## 10. Anexo A — `compose/vps.yml` (versionado)

> Archivo real: `compose/vps.yml`. Requiere Docker Compose ≥ 2.24 por
> `!override` / `!reset`. Se validó con `docker compose config` y deja
> publicado únicamente `127.0.0.1:3334`.

```yaml
# ============================================================================
# HomeServer - Stack mínimo para VPS Oracle (ARM64)
# ============================================================================
# Incluye sólo lo necesario para servir el addon:
#   - media.yml      (Comet, AIOStreams, MediaFusion + DBs)
#   - metadata.yml   (AIOMetadata + Redis)
#   - unified.yml    (addon + unified-db)
#
# No incluye Portainer, Caddy, Homepage, Uptime Kuma ni Watchtower.
# El TLS lo termina Tailscale Funnel.
#
# Uso:
#   docker network create homeserver
#   docker volume create homeserver_comet-db-data
#   docker volume create homeserver_mediafusion-db-data
#   PUBLIC_URL=https://<host>.ts.net docker compose -f compose/vps.yml up -d
#
# Requiere Docker Compose >= 2.24 por las etiquetas !override / !reset.
# Guía completa: docs/11-Guia-Oracle-Cloud.md
# ============================================================================

include:
  - media.yml
  - metadata.yml
  - unified.yml

services:
  stremio-unified:
    # Sólo loopback: Tailscale Funnel llega por 127.0.0.1.
    ports: !override
      - "127.0.0.1:3334:3334"
    environment:
      # Tailscale termina el TLS; no levantar HTTPS dentro del contenedor.
      HTTPS_PORT: ""
      TLS_CERT: ""
      TLS_KEY: ""

  aiostreams:
    # No hace falta publicar el puerto: el addon lo alcanza por la red Docker.
    ports: !reset []
    environment:
      BASE_URL: ${PUBLIC_URL:?definí PUBLIC_URL en compose/.env}

  comet:
    ports: !reset []

  mediafusion:
    ports: !reset []
    environment:
      HOST_URL: ${PUBLIC_URL:?definí PUBLIC_URL en compose/.env}

  mediafusion-worker:
    environment:
      HOST_URL: ${PUBLIC_URL:?definí PUBLIC_URL en compose/.env}

  aiometadata:
    ports: !reset []
    environment:
      HOST_NAME: ${PUBLIC_URL:?definí PUBLIC_URL en compose/.env}
```

> Si tu versión de Compose no acepta estas etiquetas, actualizá el plugin
> (`sudo apt install --only-upgrade docker-compose-plugin`) o reemplazá el
> bloque `ports` por el original y confiá en la security list + `ufw`.

---

## 11. Anexo B — Puertos y exposición

| Servicio | Puerto contenedor | Publicado en VPS | Acceso |
|---|---|---|---|
| `stremio-unified` | 3334 | `127.0.0.1:3334` | Tailscale Funnel |
| `unified-db` | 5432 | No | Sólo red Docker |
| `comet` | 8000 | No | Sólo red Docker |
| `comet-db` | 5432 | No | Sólo red Docker |
| `aiostreams` | 3000 | No | Sólo red Docker |
| `mediafusion` | 8000 | No | Sólo red Docker |
| `mediafusion-worker` | — | No | Sólo red Docker |
| `mediafusion-db` | 5432 | No | Sólo red Docker |
| `mediafusion-cache` | 6379 | No | Sólo red Docker |
| `aiometadata` | 3232 | No | Sólo red Docker |
| `aiometadata-redis` | 6379 | No | Sólo red Docker |

> `media.yml` y `metadata.yml` publican puertos en el host, pero
> `compose/vps.yml` los elimina con `!reset []`. En la VPS sólo queda
> `127.0.0.1:3334`; el resto es accesible únicamente por la red Docker.

---

## 12. Anexo C — Migración rápida (chuleta)

```bash
# ── En la PC actual ─────────────────────────────────────────────
mkdir -p backups/migration
wsl docker exec unified-db pg_dump -U unified -d unified -Fc -f /tmp/unified.dump
wsl docker cp unified-db:/tmp/unified.dump /mnt/d/HomeServer/backups/migration/unified.dump

wsl docker run --rm -v compose_aiostreams-data:/data \
  -v /mnt/d/HomeServer/backups/migration:/backup \
  alpine tar czf /backup/aiostreams-data.tar.gz -C /data .

scp -i "$env:USERPROFILE\.ssh\oracle_homeserver" `
  D:\HomeServer\backups\migration\* ubuntu@<IP>:~/migration/

# ── En la VPS ───────────────────────────────────────────────────
git clone https://github.com/wili2808/HomeServer.git ~/homeserver
cd ~/homeserver
docker network create homeserver
docker volume create homeserver_comet-db-data
docker volume create homeserver_mediafusion-db-data

# Copiar .env, .env.unified y compose/.env (scp desde Windows)
# Revisar compose/vps.yml (ya versionado) y agregar PUBLIC_URL a compose/.env

docker compose -f compose/vps.yml up -d unified-db comet-db mediafusion-db
docker cp ~/migration/unified.dump unified-db:/tmp/unified.dump
docker exec unified-db pg_restore -U unified -d unified \
  --no-owner --no-acl --clean --if-exists /tmp/unified.dump

docker volume create compose_aiostreams-data
docker run --rm -v compose_aiostreams-data:/data -v ~/migration:/backup alpine \
  sh -c "cd /data && tar xzf /backup/aiostreams-data.tar.gz"

docker compose -f compose/vps.yml build stremio-unified
docker compose -f compose/vps.yml up -d
curl -fsS http://127.0.0.1:3334/health/live

curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up --hostname=homeserver-oracle --ssh
# Habilitar HTTPS + Funnel + desactivar key expiry en el panel
sudo tailscale funnel --bg 3334

# Editar .env.unified: PUBLIC_URL, SERVER_URL, TRUST_PROXY=1, CONFIGURE_TOKEN y SESSION_SECRET
docker compose -f compose/vps.yml up -d stremio-unified
curl -fsS https://homeserver-oracle.<tailnet>.ts.net/health/ready
```

---

## 13. Referencias

- `docs/08-Guia-Server.md` — operación actual en la PC.
- `docs/04-Backups.md` — backup/restore local.
- `docs/planning/07-EXECUTION-TRACKER.md` — estado y próximos pasos.
- `docs/planning/03-FEATURE-BREAKDOWN.md` — F07 (Tailscale), F09 (backups), F10 (monitoreo).
- Oracle Cloud Free Tier: <https://www.oracle.com/cloud/free/>
- Tailscale Funnel: <https://tailscale.com/kb/1223/funnel>
- `sslip.io`: <https://sslip.io/>
- Docker Engine en Ubuntu: <https://docs.docker.com/engine/install/ubuntu/>
