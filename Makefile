# ─── HomeServer - Comandos Rápidos ─────────────────────────────────────────

.PHONY: help up down restart ps logs backup restore

help: ## Muestra esta ayuda
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

up: ## Levanta todos los servicios
	docker compose up -d

down: ## Detiene todos los servicios
	docker compose down

restart: ## Reinicia todos los servicios
	docker compose restart

ps: ## Muestra el estado de los servicios
	docker compose ps

logs: ## Muestra logs en tiempo real
	docker compose logs -f

backup: ## Ejecuta el script de backup
	@powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup.ps1

restore: ## Ejecuta el script de restauración
	@powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore.ps1
