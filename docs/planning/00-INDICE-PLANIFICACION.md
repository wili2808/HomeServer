# Índice de Planificación — HomeServer Unified

> **Objetivo:** Documentos guía para ejecutar el trabajo de forma prolija, trazable y con calidad profesional.
> Cada documento es una **tarea ejecutable** con checklist, criterios de aceptación y dependencias.

---

## 📋 Estructura de Documentos

| # | Documento | Propósito | Estado |
|---|-----------|-----------|--------|
| **01** | `01-LIMPIEZA-SEGURIDAD-GITHUB.md` | Limpieza de secretos, historial Git, hardening para publicación segura en GitHub | 🟡 Pendiente |
| **02** | `02-ROADMAP-DESPLIEGUE-PROFESIONAL.md` | Fases para llevar el addon a producción profesional (Stremio-ready, 24/7, observable) | 🟡 Pendiente |
| **03** | `03-FEATURE-BREAKDOWN.md` | Desglose completo en features independientes, ordenadas por dependencias | 🟡 Pendiente |
| **04** | `04-TEST-STRATEGY.md` | Estrategia de testing: unit, integration, contract, e2e, performance, security | 🟡 Pendiente |
| **05** | `05-CI-CD-PIPELINE.md` | Pipeline GitHub Actions: lint, test, build, scan, deploy, release | 🟡 Pendiente |
| **06** | `06-QUALITY-GATES.md` | Quality gates obligatorios por fase (Definition of Done) | 🟡 Pendiente |
| **07** | `07-EXECUTION-TRACKER.md` | Tracker de ejecución: estado, due dates, bloqueos, responsable | 🟡 Pendiente |

---

## 🎯 Cómo Usar Esta Planificación

1. **Leer en orden** (01 → 07) para entender el flujo completo
2. **Ejecutar 01 primero** — es bloqueante para cualquier push a GitHub público
3. **Features en 03** se trabajan en ramas `feature/<nombre>` con PRs a `develop`
4. **Cada feature** tiene su propio checklist en 03 y quality gates en 06
5. **Tracker 07** se actualiza diariamente para visibilidad de progreso

---

## 🔗 Referencias Existentes (No Duplicar)

| Documento | Contenido Clave |
|-----------|-----------------|
| `09-Auditoria.md` | Hallazgos P0-P3, quick wins, plan 90 días, opciones nube |
| `10-Auditoria-2026-11-19.md` | Bloques 1-7 implementados, pendientes Fase 2/3 |
| `06-Progreso.md` | Bitácora completa sesiones 1-15, decisiones técnicas |
| `07-Desarrollo.md` | Plan original por etapas (0-7), arquitectura, decisiones |
| `08-Guia-Server.md` | Guía operativa: arranque, URLs, tests, troubleshooting |
| `05-Seguridad.md` | Consideraciones básicas (actualizar con hallazgos P0) |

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

> **Ejecutar `01-LIMPIEZA-SEGURIDAD-GITHUB.md` completo antes de cualquier otra cosa.**
> Sin esto, el repositorio no es publicable ni colaborable de forma segura.