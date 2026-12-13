# Documentación — HomeServer

> **Empezá acá:** [`00-ESTADO-PROYECTO.md`](00-ESTADO-PROYECTO.md) — qué está
> implementado, qué falta y cuál es el próximo paso.
>
> La numeración conserva los IDs históricos. Los documentos `06`, `07`, `09` y `10`
> ya no están en la raíz: se movieron a [`archive/`](archive/README.md).

## 1. Estado y rumbo

| Documento | Rol |
|-----------|-----|
| [`00-ESTADO-PROYECTO.md`](00-ESTADO-PROYECTO.md) | **Fuente de verdad:** estado, backlog priorizado, blockers |
| [`00-Roadmap.md`](00-Roadmap.md) | **Único roadmap de producto** (fases 1–7) |
| [`planning/02-ANEXO-DESPLIEGUE.md`](planning/02-ANEXO-DESPLIEGUE.md) | Anexo: dónde corre y cómo se termina el TLS |
| [`planning/07-EXECUTION-TRACKER.md`](planning/07-EXECUTION-TRACKER.md) | Bitácora de ejecución, métricas y blockers |

## 2. Cómo se trabaja

| Documento | Rol |
|-----------|-----|
| [`planning/00-INDICE-PLANIFICACION.md`](planning/00-INDICE-PLANIFICACION.md) | Índice de planificación |
| [`planning/03-FEATURE-BREAKDOWN.md`](planning/03-FEATURE-BREAKDOWN.md) | Detalle ejecutable por feature (F01–F17) |
| [`planning/04-TEST-STRATEGY.md`](planning/04-TEST-STRATEGY.md) | Estrategia de testing |
| [`planning/05-CI-CD-PIPELINE.md`](planning/05-CI-CD-PIPELINE.md) | Pipeline y gates |
| [`planning/06-QUALITY-GATES.md`](planning/06-QUALITY-GATES.md) | Definition of Done |
| [`planning/01-LIMPIEZA-SEGURIDAD-GITHUB.md`](planning/01-LIMPIEZA-SEGURIDAD-GITHUB.md) | Procedimiento ya ejecutado (F01) |

## 3. Cómo es y cómo se opera

| Documento | Uso |
|-----------|-----|
| [`01-Instalacion.md`](01-Instalacion.md) | Instalar desde cero |
| [`02-Arquitectura.md`](02-Arquitectura.md) | Topología, puertos y config server-side |
| [`03-Servicios.md`](03-Servicios.md) | Inventario de servicios |
| [`04-Backups.md`](04-Backups.md) | Backup, restore y verificación |
| [`05-Seguridad.md`](05-Seguridad.md) | Postura de seguridad actual |
| [`08-Guia-Server.md`](08-Guia-Server.md) | Operación diaria y troubleshooting |
| [`11-Guia-Oracle-Cloud.md`](11-Guia-Oracle-Cloud.md) | Migración a VPS gratuita |
| [`12-Monitoreo-Externo.md`](12-Monitoreo-Externo.md) | Healthchecks, SLO/SLI y alertas |
| [`13-Metricas-Prometheus.md`](13-Metricas-Prometheus.md) | Scrape, PromQL y alertas |

## 4. Referencia

| Documento | Uso |
|-----------|-----|
| [`api/openapi.yaml`](api/openapi.yaml) | Contrato HTTP del addon y del panel |
| [`runbooks/`](runbooks/README.md) | Incidentes paso a paso |

## 5. Archivo histórico

Documentos que explican **cómo se llegó hasta acá**. No se reescriben; solo se
consultan si hace falta contexto.

| Documento | Qué contiene |
|-----------|--------------|
| [`archive/06-Progreso.md`](archive/06-Progreso.md) | Sesiones 1–16 y decisiones del momento |
| [`archive/07-Desarrollo.md`](archive/07-Desarrollo.md) | Plan original del addon |
| [`archive/09-Auditoria.md`](archive/09-Auditoria.md) | Auditoría 2026-11-11 |
| [`archive/10-Auditoria-2026-11-19.md`](archive/10-Auditoria-2026-11-19.md) | Auditoría y bloques 1–7 |

---

## Regla de oro

- **Estado:** solo en `00-ESTADO-PROYECTO.md`.
- **Rumbo:** solo en `00-Roadmap.md`.
- **Trabajo:** `planning/03` + `planning/07`.
- **Operación:** documentos sueltos + `runbooks/`.
- **Historia:** `archive/`.
