# Instalación

## Requisitos

- **Docker** (v24.0+)
- **Docker Compose** (v2.20+ para soporte `include`)
- **Git** (para clonar y versionar)
- **Windows** (el proyecto está pensado para Windows, pero los servicios son multiplataforma)

## Pasos

1. Clonar el repositorio:
   ```bash
   git clone <repo-url> HomeServer
   cd HomeServer
   ```

2. Crear variables de entorno:
   ```bash
   cp .env.example .env
   ```
   Editar `.env` con los valores correspondientes.

3. Crear directorios de datos locales:
   ```bash
   mkdir -p data\portainer data\uptime-kuma configs\homepage
   ```

4. Iniciar los servicios:
   ```bash
   docker compose up -d
   ```

5. Verificar que todo esté corriendo:
   ```bash
   docker compose ps
   ```

## Acceso a los servicios

| Servicio   | URL                    |
|------------|------------------------|
| Portainer  | http://localhost:9000  |
| Homepage   | http://localhost:3000  |
| Uptime Kuma| http://localhost:3001  |
| MyTrakt    | http://localhost:8080  |
