# Runbook — Revocar una configuración / dispositivo

> Cuándo: un dispositivo se perdió, una URL de addon se filtró o hay que cortar
> el acceso de un `configId` sin afectar a los demás.

## 1. Cómo funciona

- Cada instalación de Stremio usa un `configId` de 128 bits (`/c/<configId>/...`).
- La config está cifrada en `unified-db` (`user_configs`).
- `revokeConfig` es un **soft delete**: marca `revoked = TRUE`. El `configId`
  deja de existir para el addon (404) pero la fila se conserva.
- La revocación es inmediata: se limpia la caché en memoria y la caché de
  respuestas de ese `configId`.

> La lista de dispositivos en el panel es **F12 (pendiente)**. Hoy la revocación
> se hace por API o SQL; abajo están ambos caminos.

## 2. Listar configs activas

```bash
docker exec unified-db psql -U unified -d unified -c \
  "SELECT config_id, revoked, created_at, updated_at, expires_at
     FROM user_configs
    ORDER BY created_at DESC;"
```

Interpretación:

- `revoked = f` y `expires_at` futuro → activa;
- `revoked = t` → ya revocada;
- `expires_at` pasado → vencida (el addon devuelve 404 igual).

## 3. Revocar por API (recomendado)

Requiere `CONFIGURE_TOKEN`:

```bash
TOKEN='<CONFIGURE_TOKEN>'
ID='<configId>'

curl -fsS -X DELETE \
  -H "X-Configure-Token: $TOKEN" \
  "http://127.0.0.1:3334/api/config/$ID"
# {"configId":"...","revoked":true}
```

Si el addon está detrás de Tailscale/proxy, usar `https://<host>` en lugar de
`127.0.0.1:3334`.

Verificar:

```bash
curl -s -o /dev/null -w '%{http_code}\n' "http://127.0.0.1:3334/c/$ID/manifest.json"
# 404
```

## 4. Revocar por SQL (si la API no está disponible)

```bash
docker exec unified-db psql -U unified -d unified -c \
  "UPDATE user_configs
      SET revoked = TRUE, updated_at = NOW()
    WHERE config_id = '<configId>' AND revoked = FALSE;"
```

Luego **reiniciar el addon** para descartar la caché de lookup (60 s por
defecto) y las respuestas cacheadas:

```bash
docker compose -f <compose> restart stremio-unified
```

## 5. Revocar todas (contención)

Si se filtró `CONFIG_ENCRYPTION_KEY` o el addon quedó expuesto:

```bash
docker exec unified-db psql -U unified -d unified -c \
  "UPDATE user_configs SET revoked = TRUE WHERE revoked = FALSE;"
docker compose -f <compose> restart stremio-unified
```

Después:

1. Rotar `CONFIG_ENCRYPTION_KEY` (ver `secret-rotation.md`).
2. Generar una config nueva desde `/configure`.
3. Reinstalar el addon en cada dispositivo con la URL nueva.

## 6. Confirmar el impacto

- El dispositivo revocado: al abrir Stremio, el addon devuelve “Addon no
  encontrado” o deja de cargar catálogos.
- Los demás `configId` siguen funcionando: probar su manifiesto.
- El check externo puede marcar el manifiesto de prueba si usaba el `configId`
  revocado: actualizarlo.

```bash
for id in <id1> <id2>; do
  printf '%s -> ' "$id"
  curl -s -o /dev/null -w '%{http_code}\n' "http://127.0.0.1:3334/c/$id/manifest.json"
done
```

## 7. Reinstalar en el dispositivo

1. Abrir `/configure` e ingresar el token en el login (o `/configure?token=<CONFIGURE_TOKEN>`).
2. Guardar la config y copiar la URL `/c/<nuevo>/manifest.json`.
3. En Stremio: Addons → desinstalar el viejo → instalar con la URL nueva.
4. Verificar catálogos y un stream.

## 8. Prevención

- Usar `CONFIGURE_TOKEN` (login del panel o `X-Configure-Token`) siempre que el addon salga de la LAN.
- No compartir la URL con `configId` en capturas o chats.
- Revisar `user_configs` una vez al mes.
- Cuando F12 esté implementado, usar “Mis Dispositivos” para revocar con un clic.
