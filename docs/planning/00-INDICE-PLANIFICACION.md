# Índice de Planificación — HomeServer Unified

> **Estado actual:** [`../00-ESTADO-PROYECTO.md`](../00-ESTADO-PROYECTO.md).
> Ese documento manda; aquí solo está el detalle de planificación.

> **Objetivo:** Documentos guía para ejecutar el trabajo de forma prolija, trazable y con calidad profesional.
> Cada documento es una **tarea ejecutable** con checklist, criterios de aceptación y dependencias.

---

## 📋 Estructura de Documentos

| # | Documento | Propósito | Estado |
|---|-----------|-----------|--------|
| **01** | `01-LIMPIEZA-SEGURIDAD-GITHUB.md` | Limpieza de secretos, historial Git, hardening para publicación segura en GitHub | ✅ Ejecutado (F01) |
| **02** | `02-ANEXO-DESPLIEGUE.md` | **Anexo:** dónde corre el addon y cómo se termina el TLS (opciones, diagramas, variables) | 🟢 Referencia viva |
| **03** | `03-FEATURE-BREAKDOWN.md` | Desglose completo en features independientes, ordenadas por dependencias | 🟢 Referencia viva |
| **04** | `04-TEST-STRATEGY.md` | Estrategia de testing: unit, integration, contract, e2e, performance, security | 🟢 Referencia viva (211 tests) |
| **05** | `05-CI-CD-PIPELINE.md` | Pipeline GitHub Actions: lint, test, build, scan, deploy, release | 🟡 Workflow listo; billing bloquea runs |
| **06** | `06-QUALITY-GATES.md` | Quality gates obligatorios por fase (Definition of Done) | 🟡 Gate de coverage 80 % sin cumplir |
| **07** | `07-EXECUTION-TRACKER.md` | Tracker de ejecución: estado, due dates, bloqueos, responsable | 🟢 Actualizado |

---

## 🎯 Cómo usar esta planificación

1. **Estado y prioridades:** [`../00-ESTADO-PROYECTO.md`](../00-ESTADO-PROYECTO.md).
2. **Roadmap único:** [`../00-Roadmap.md`](../00-Roadmap.md).
3. **Qué construir:** features en `03`, en ramas `feature/<slug>` con PR a `develop`.
4. **Cómo probar y cuándo está Done:** `04` y `06`.
5. **Dónde corre:** `02-ANEXO-DESPLIEGUE.md`.
6. **Qué se ejecutó:** `07-EXECUTION-TRACKER.md`.

---

## 🔗 Referencias existentes (no duplicar)

| Documento | Contenido clave |
|-----------|-----------------|
| [`../archive/09-Auditoria.md`](../archive/09-Auditoria.md) | Hallazgos P0-P3, quick wins, plan 90 días, opciones nube (histórico) |
| [`../archive/10-Auditoria-2026-11-19.md`](../archive/10-Auditoria-2026-11-19.md) | Bloques 1-7 implementados (histórico) |
| [`../archive/06-Progreso.md`](../archive/06-Progreso.md) | Bitácora de sesiones 1–16 (histórico) |
| [`../archive/07-Desarrollo.md`](../archive/07-Desarrollo.md) | Plan original por etapas (histórico) |
| [`../08-Guia-Server.md`](../08-Guia-Server.md) | Guía operativa: arranque, URLs, tests, troubleshooting |
| [`../05-Seguridad.md`](../05-Seguridad.md) | Postura de seguridad actual |

---

## 📦 Convenciones de Trabajo

| Convención | Detalle |
|------------|---------|
| **Ramas** | `feature/<slug>`, `fix/<slug>`, `chore/<slug>`, `docs/<slug>` |
| **Commits** | Conventional Commits: `feat(scope): descripción` |
| **PRs** | Hacia `develop`, requieren: CI verde, 1 approval, tests pasan |
| **Versionado** | SemVer desde `package.json`, tags `v<major>.<minor>.<patch>` |
| **Environment** | `.env.example` + `.env.unified.example` siempre actualizados |
| **Documentación** | Actualizar `docs/` en mismo PR que el código |

---

## ⚡ Próximo Paso Inmediato

> **1. Resolver el TLS antes del 2026-12-22** (el cert `local-ip.co` no se renueva):
> migrar a Oracle + Tailscale Funnel o publicar con Caddy + `sslip.io`.
> **2.** Desbloquear GitHub Actions (billing) o usar `scripts/ci-local.ps1`.
> **3.** Configurar backups remotos, Healthchecks y Grafana Cloud.
>
> El resto del backlog está priorizado en
> [`../00-ESTADO-PROYECTO.md`](../00-ESTADO-PROYECTO.md#4-qué-falta-backlog-ordenado).