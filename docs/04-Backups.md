# Backups

## Estrategia

Se respalda únicamente `data/` (datos persistentes de los contenedores).
Los contenedores y configuraciones se reconstruyen desde el repositorio.

## Qué se respalda

- `data/portainer/` - Configuración de Portainer
- `data/uptime-kuma/` - Base de datos de Uptime Kuma
- `configs/` - Archivos de configuración personalizados

## Scripts

### backup.ps1
Crea un archivo `.tar.gz` con fecha en `backups/`.

### restore.ps1
Restaura el backup más reciente desde `backups/` a `data/`.

## Automatización

Programar en el Programador de Tareas de Windows:

- **Frecuencia**: Diaria
- **Acción**: `powershell -File scripts\backup.ps1`
- **Retención**: 7 backups rotativos
