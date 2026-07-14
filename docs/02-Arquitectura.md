# Arquitectura

## Topología de red

```
                   ┌──────────────────┐
                   │   Cloudflare     │
                   │    Tunnel        │
                   └────────┬─────────┘
                            │ (tunel saliente)
                   ┌────────▼─────────┐
                   │   Homepage       │
                   │   (Dashboard)    │
                   └────────┬─────────┘
                            │
        ┌───────────────────┼───────────────────┐
        │                   │                   │
┌───────▼───────┐   ┌───────▼───────┐   ┌───────▼───────┐
│  Management   │   │  Multimedia  │   │  Monitoring   │
│               │   │              │   │               │
│  Portainer    │   │  AIOStreams  │   │  Watchtower   │
│  Homepage     │   │  Torrentio   │   │  Uptime Kuma  │
│  Cloudflare   │   │  Comet       │   │               │
│               │   │  MediaFusion │   │               │
│               │   │  MediaFusion │   │               │
└───────┬───────┘   └───────┬───────┘   └───────┬───────┘
        │                   │                   │
        └───────────────────┼───────────────────┘
                            │
                   ┌────────▼─────────┐
                   │  Docker Network  │
                   │  "homeserver"    │
                   └──────────────────┘
```

## Principios

- **Un servicio por contenedor**: cada servicio opera de forma independiente.
- **Red compartida**: todos los servicios se comunican a través de la red bridge `homeserver`.
- **Configuración externa**: los archivos de configuración se almacenan en `configs/` y se montan como volúmenes.
- **Datos persistentes separados**: los datos de los contenedores se almacenan en `data/` (excluido del repositorio).
- **Sin código propio**: el proyecto orquesta imágenes de terceros; no hay código fuente que mantener.
