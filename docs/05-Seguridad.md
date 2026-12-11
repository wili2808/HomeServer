# Seguridad

## Consideraciones para entorno local

- El servidor corre únicamente en la red local.
- Los puertos de los servicios solo son accesibles desde `localhost` por defecto.
- Cloudflare Tunnel permite el acceso remoto sin exponer puertos en el router.

## Buenas prácticas

1. **Contraseñas**: cambiar la contraseña por defecto de Portainer en el primer inicio.
2. **.env**: nunca versionar el archivo `.env` (ya está en `.gitignore`).
3. **Cloudflare Tunnel**: usar un token de túnel dedicado, no compartido.
4. **Firewall**: bloquear puertos de administración (9000, 3002) en el firewall de Windows si no se necesitan desde otros dispositivos locales.
5. **Actualizaciones**: Watchtower mantiene los contenedores actualizados automáticamente.
6. **Backups**: mantener backups actualizados de `data/` por si falla algún contenedor.

## Acceso remoto

Cloudflare Tunnel es el único punto de entrada desde Internet.
No se abre ningún puerto en el router. El túnel realiza una conexión saliente hacia Cloudflare.
