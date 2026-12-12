# ─── HomeServer - Comandos Rápidos ─────────────────────────────────────────

.PHONY: help up down restart ps logs backup restore verify-backup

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

# Los scripts viven en Bash (Linux/WSL). En Windows sin bash se usa el wrapper .ps1.
backup: ## Ejecuta el backup (unified + volúmenes + secretos)
	@if command -v bash >/dev/null 2>&1; then bash scripts/backup.sh; else powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup.ps1; fi

restore: ## Ejecuta la restauración del último backup
	@if command -v bash >/dev/null 2>&1; then bash scripts/restore.sh --latest; else powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore.ps1 --latest; fi

verify-backup: ## Verifica checksum + restore de prueba del último backup
	@if command -v bash >/dev/null 2>&1; then bash scripts/verify-backup.sh --latest --full; else powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore.ps1 --latest --dry-run; fi
