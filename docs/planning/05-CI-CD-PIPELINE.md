# 05 — CI/CD Pipeline (GitHub Actions)

> **Objetivo:** Pipeline completo: lint → test → audit → build → scan → sign → push → deploy staging → release → rollback.
> Basado en auditoría: `.github/workflows/ci.yml` YA CREADO (Bloque 7), completar y extender.

> **Estado real (2026-12-13):** `ci.yml` y `dependabot.yml` están completos
> (gitleaks, lint, tests+cobertura, audit, build, Trivy, SBOM, GHCR). **Los runs
> fallan por billing de GitHub, no por el workflow.** Mientras tanto se usa
> `scripts/ci-local.ps1`. Firma cosign y release automation (F15) quedan pendientes.

---

## 🎯 Pipeline Overview

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           GITHUB ACTIONS PIPELINE                             │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  PR to develop          Push to master           Tag v*                     │
│  ─────────────          ──────────────          ──────                      │
│       │                       │                    │                         │
│       ▼                       ▼                    ▼                         │
│  ┌─────────┐            ┌─────────┐          ┌─────────┐                   │
│  │ LINT    │            │ LINT    │          │ LINT    │                   │
│  └────┬────┘            └────┬────┘          └────┬────┘                   │
│       │                       │                    │                         │
│       ▼                       ▼                    ▼                         │
│  ┌─────────┐            ┌─────────┐          ┌─────────┐                   │
│  │ TEST    │            │ TEST    │          │ TEST    │                   │
│  │ (unit,  │            │ (unit,  │          │ (unit,  │                   │
│  │  integ, │            │  integ, │          │  integ, │                   │
│  │  contr) │            │  contr) │          │  contr) │                   │
│  └────┬────┘            └────┬────┘          └────┬────┘                   │
│       │                       │                    │                         │
│       ▼                       ▼                    ▼                         │
│  ┌─────────┐            ┌─────────┐          ┌─────────┐                   │
│  │ AUDIT   │            │ AUDIT   │          │ AUDIT   │                   │
│  └────┬────┘            └────┬────┘          └────┬────┘                   │
│       │                       │                    │                         │
│       ▼                       ▼                    ▼                         │
│  ┌─────────┐            ┌─────────┐          ┌─────────┐                   │
│  │ BUILD   │            │ BUILD   │          │ BUILD   │                   │
│  │ Docker  │            │ Docker  │          │ Docker  │                   │
│  └────┬────┘            └────┬────┘          └────┬────┘                   │
│       │                       │                    │                         │
│       ▼                       ▼                    ▼                         │
│  ┌─────────┐            ┌─────────┐          ┌─────────┐                   │
│  │ SCAN    │            │ SCAN    │          │ SCAN    │                   │
│  │ Trivy   │            │ Trivy   │          │ Trivy   │                   │
│  └────┬────┘            └────┬────┘          └────┬────┘                   │
│       │                       │                    │                         │
│       ▼                       ▼                    ▼                         │
│  ┌─────────┐            ┌─────────┐          ┌─────────┐                   │
│  │ SBOM    │            │ SBOM    │          │ SBOM    │                   │
│  │ (syft)  │            │ (syft)  │          │ (syft)  │                   │
│  └────┬────┘            └────┬────┘          └────┬────┘                   │
│       │                       │                    │                         │
│       ▼                       ▼                    ▼                         │
│  ❌ STOP                    ┌─────────┐          ┌─────────┐                   │
│                             │ PUSH    │          │ SIGN    │                   │
│                             │ GHCR    │          │ Cosign  │                   │
│                             │ :sha    │          │ Keyless │                   │
│                             │ :develop│          └────┬────┘                   │
│                             └────┬────┘               │                         │
│                                  │                    ▼                         │
│                                  │            ┌─────────┐                   │
│                                  │            │ RELEASE │                   │
│                                  │            │ GH Rel  │                   │
│                                  │            │ :vX.Y.Z │                   │
│                                  │            │ :latest │                   │
│                                  │            └────┬────┘                   │
│                                  │                 │                         │
│                                  ▼                 ▼                         │
│                          ┌─────────────┐    ┌─────────────┐                │
│                          │ DEPLOY      │    │ DEPLOY      │                │
│                          │ STAGING     │    │ PROD (manual)│               │
│                          │ (auto PR)   │    │ (workflow_  │               │
│                          └─────────────┘    │  dispatch)  │               │
│                                             └─────────────┘                │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 📋 Workflows

### 1. `ci.yml` — Pipeline Principal (PR + Push)

**Archivo:** `.github/workflows/ci.yml`

```yaml
name: CI

on:
  push:
    branches: [master, develop]
  pull_request:
    branches: [master, develop]
  workflow_dispatch: {}

env:
  REGISTRY: ghcr.io
  IMAGE_NAME: ${{ github.repository }}/homeserver-unified
  NODE_VERSION: '22'

jobs:
  # ════════════════════════════════════════════════════════════════════════
  # LINT
  # ════════════════════════════════════════════════════════════════════════
  lint:
    name: Lint (ESLint 9)
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v4
      
      - name: Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: 'npm'
          cache-dependency-path: '.build/stremio-unified/package-lock.json'
      
      - name: Install dependencies
        working-directory: .build/stremio-unified
        run: npm ci
      
      - name: Run ESLint
        working-directory: .build/stremio-unified
        run: npm run lint

  # ════════════════════════════════════════════════════════════════════════
  # TEST (Matrix por tipo)
  # ════════════════════════════════════════════════════════════════════════
  test:
    name: Test (${{ matrix.suite }})
    runs-on: ubuntu-latest
    needs: lint
    strategy:
      fail-fast: false
      matrix:
        suite: [unit, integration, contract, security]
    services:
      postgres:
        image: postgres:17-alpine
        env:
          POSTGRES_DB: unified_test
          POSTGRES_USER: test
          POSTGRES_PASSWORD: test
        ports: [5432:5432]
        options: >-
          --health-cmd="pg_isready -U test"
          --health-interval=10s
          --health-timeout=5s
          --health-retries=5
      redis:
        image: redis:8-alpine
        ports: [6379:6379]
        options: >-
          --health-cmd="redis-cli ping"
          --health-interval=10s
          --health-timeout=5s
          --health-retries=5
    steps:
      - name: Checkout
        uses: actions/checkout@v4
      
      - name: Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: 'npm'
          cache-dependency-path: '.build/stremio-unified/package-lock.json'
      
      - name: Install dependencies
        working-directory: .build/stremio-unified
        run: npm ci
      
      - name: Run Tests (${{ matrix.suite }})
        working-directory: .build/stremio-unified
        env:
          DATABASE_URL: postgresql://test:test@localhost:5432/unified_test
          REDIS_URL: redis://localhost:6379
          NODE_ENV: test
          # Secrets para contract tests (mock, no reales)
          TRAKT_CLIENT_ID: test
          TRAKT_CLIENT_SECRET: test
          TMDB_API_KEY: test
          RPDB_API_KEY: test
          FANART_API_KEY: test
        run: npm run test:${{ matrix.suite }}
      
      - name: Upload Coverage (unit only)
        if: matrix.suite == 'unit'
        uses: codecov/codecov-action@v4
        with:
          files: .build/stremio-unified/coverage/lcov.info
          flags: unittests
          name: codecov-unit

  # ════════════════════════════════════════════════════════════════════════
  # AUDIT
  # ════════════════════════════════════════════════════════════════════════
  audit:
    name: Security Audit
    runs-on: ubuntu-latest
    needs: lint
    steps:
      - name: Checkout
        uses: actions/checkout@v4
      
      - name: Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: 'npm'
          cache-dependency-path: '.build/stremio-unified/package-lock.json'
      
      - name: Install dependencies
        working-directory: .build/stremio-unified
        run: npm ci
      
      - name: Run npm audit (critical only)
        working-directory: .build/stremio-unified
        run: npm audit --omit=dev --audit-level=critical
      
      - name: Run gitleaks
        uses: gitleaks/gitleaks-action@v2
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        with:
          args: '--config=.gitleaks.toml --verbose'

  # ════════════════════════════════════════════════════════════════════════
  # BUILD (Docker)
  # ════════════════════════════════════════════════════════════════════════
  build:
    name: Build Docker Image
    runs-on: ubuntu-latest
    needs: [test, audit]
    permissions:
      contents: read
      packages: write  # para GHCR
    steps:
      - name: Checkout
        uses: actions/checkout@v4
      
      - name: Set up Docker Buildx
        uses: docker/setup-buildx-action@v3
      
      - name: Log in to GHCR
        if: github.event_name != 'pull_request'
        uses: docker/login-action@v3
        with:
          registry: ${{ env.REGISTRY }}
          username: ${{ github.actor }}
          password: ${{ secrets.GHCR_TOKEN }}
      
      - name: Extract metadata
        id: meta
        uses: docker/metadata-action@v5
        with:
          images: ${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}
          tags: |
            type=ref,event=branch
            type=sha,prefix=
            type=raw,value=latest,enable={{is_default_branch}}
            type=raw,value=develop,enable={{equals(github.ref, 'refs/heads/develop')}}
      
      - name: Build and push
        uses: docker/build-push-action@v5
        with:
          context: .build/stremio-unified
          push: ${{ github.event_name != 'pull_request' }}
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha
          cache-to: type=gha,mode=max
          platforms: linux/amd64,linux/arm64

  # ════════════════════════════════════════════════════════════════════════
  # SCAN (Trivy)
  # ════════════════════════════════════════════════════════════════════════
  scan:
    name: Vulnerability Scan (Trivy)
    runs-on: ubuntu-latest
    needs: build
    if: github.event_name != 'pull_request'
    steps:
      - name: Checkout
        uses: actions/checkout@v4
      
      - name: Run Trivy scanner
        uses: aquasecurity/trivy-action@master
        with:
          image-ref: ${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}:${{ github.sha }}
          format: 'sarif'
          output: 'trivy-results.sarif'
          severity: 'HIGH,CRITICAL'
          ignore-unfixed: true
      
      - name: Upload Trivy results to GitHub Security
        uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: 'trivy-results.sarif'

  # ════════════════════════════════════════════════════════════════════════
  # SBOM (Syft)
  # ════════════════════════════════════════════════════════════════════════
  sbom:
    name: Generate SBOM
    runs-on: ubuntu-latest
    needs: build
    if: github.event_name != 'pull_request'
    steps:
      - name: Checkout
        uses: actions/checkout@v4
      
      - name: Generate SBOM
        uses: anchore/sbom-action@v0
        with:
          image: ${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}:${{ github.sha }}
          format: spdx-json
          output-file: sbom.spdx.json
      
      - name: Upload SBOM artifact
        uses: actions/upload-artifact@v4
        with:
          name: sbom-${{ github.sha }}
          path: sbom.spdx.json
          retention-days: 90

  # ════════════════════════════════════════════════════════════════════════
  # SIGN (Cosign keyless) — Solo master/tags
  # ════════════════════════════════════════════════════════════════════════
  sign:
    name: Sign Image (Cosign)
    runs-on: ubuntu-latest
    needs: [build, scan, sbom]
    if: github.ref == 'refs/heads/master' || startsWith(github.ref, 'refs/tags/v')
    permissions:
      id-token: write  # para OIDC
      packages: read
    steps:
      - name: Checkout
        uses: actions/checkout@v4
      
      - name: Install cosign
        uses: sigstore/cosign-installer@v3
      
      - name: Sign image
        env:
          COSIGN_EXPERIMENTAL: 'true'
        run: |
          cosign sign --yes \
            --annotation "github.workflow=${{ github.workflow }}" \
            --annotation "github.run_id=${{ github.run_id }}" \
            ${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}:${{ github.sha }}
      
      - name: Verify signature
        run: |
          cosign verify \
            --certificate-identity-regexp "https://github.com/${{ github.repository }}" \
            --certificate-oidc-issuer "https://token.actions.githubusercontent.com" \
            ${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}:${{ github.sha }}

  # ════════════════════════════════════════════════════════════════════════
  # DEPLOY STAGING (PRs a develop)
  # ════════════════════════════════════════════════════════════════════════
  deploy-staging:
    name: Deploy to Staging
    runs-on: ubuntu-latest
    needs: [build, scan]
    if: github.event_name == 'pull_request' && github.base_ref == 'develop'
    environment: staging
    steps:
      - name: Checkout
        uses: actions/checkout@v4
      
      - name: Deploy to Staging VPS
        uses: appleboy/ssh-action@v1
        with:
          host: ${{ secrets.STAGING_HOST }}
          username: ${{ secrets.STAGING_USER }}
          key: ${{ secrets.STAGING_SSH_KEY }}
          script: |
            cd /opt/homeserver-staging
            docker compose pull stremio-unified
            docker compose up -d stremio-unified
            sleep 15
            curl -f http://localhost:3334/health/live || exit 1
      
      - name: Comment PR with Staging URL
        uses: actions/github-script@v7
        with:
          script: |
            github.rest.issues.createComment({
              issue_number: context.issue.number,
              owner: context.repo.owner,
              repo: context.repo.repo,
              body: '🚀 Staging deployed: https://staging.homeserver.example.com (valid 7 days)'
            })
```

---

### 2. `release.yml` — Release Automation

**Archivo:** `.github/workflows/release.yml`

```yaml
name: Release

on:
  push:
    tags:
      - 'v*'
  workflow_dispatch:
    inputs:
      version:
        description: 'Version to release (e.g., v1.2.3)'
        required: true
        type: string

env:
  REGISTRY: ghcr.io
  IMAGE_NAME: ${{ github.repository }}/homeserver-unified

jobs:
  # ════════════════════════════════════════════════════════════════════════
  # RELEASE
  # ════════════════════════════════════════════════════════════════════════
  release:
    name: Create Release
    runs-on: ubuntu-latest
    permissions:
      contents: write
      packages: read
    steps:
      - name: Checkout
        uses: actions/checkout@v4
        with:
          fetch-depth: 0  # para changelog
      
      - name: Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: '22'
      
      - name: Generate Changelog
        id: changelog
        run: |
          npm install -g conventional-changelog-cli
          VERSION=${GITHUB_REF_NAME#v}
          conventional-changelog -p angular -i CHANGELOG.md -s -r 0
          echo "changelog<<EOF" >> $GITHUB_OUTPUT
          cat CHANGELOG.md | head -200 >> $GITHUB_OUTPUT
          echo "EOF" >> $GITHUB_OUTPUT
      
      - name: Create GitHub Release
        uses: softprops/action-gh-release@v1
        with:
          tag_name: ${{ github.ref_name }}
          name: Release ${{ github.ref_name }}
          body: ${{ steps.changelog.outputs.changelog }}
          draft: false
          prerelease: ${{ contains(github.ref_name, 'rc') || contains(github.ref_name, 'beta') }}
          generate_release_notes: false

  # ════════════════════════════════════════════════════════════════════════
  # BUILD RELEASE IMAGES
  # ════════════════════════════════════════════════════════════════════════
  build-release:
    name: Build Release Images
    runs-on: ubuntu-latest
    needs: release
    permissions:
      packages: write
    steps:
      - name: Checkout
        uses: actions/checkout@v4
      
      - name: Set up Docker Buildx
        uses: docker/setup-buildx-action@v3
      
      - name: Log in to GHCR
        uses: docker/login-action@v3
        with:
          registry: ${{ env.REGISTRY }}
          username: ${{ github.actor }}
          password: ${{ secrets.GHCR_TOKEN }}
      
      - name: Extract metadata
        id: meta
        uses: docker/metadata-action@v5
        with:
          images: ${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}
          tags: |
            type=semver,pattern={{version}}
            type=semver,pattern={{major}}.{{minor}}
            type=raw,value=latest
      
      - name: Build and push release
        uses: docker/build-push-action@v5
        with:
          context: .build/stremio-unified
          push: true
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha
          cache-to: type=gha,mode=max
          platforms: linux/amd64,linux/arm64

  # ════════════════════════════════════════════════════════════════════════
  # SIGN RELEASE
  # ════════════════════════════════════════════════════════════════════════
  sign-release:
    name: Sign Release Images
    runs-on: ubuntu-latest
    needs: build-release
    permissions:
      id-token: write
      packages: read
    steps:
      - name: Install cosign
        uses: sigstore/cosign-installer@v3
      
      - name: Sign all release tags
        env:
          COSIGN_EXPERIMENTAL: 'true'
        run: |
          for tag in ${{ github.ref_name }} latest; do
            cosign sign --yes \
              --annotation "github.workflow=${{ github.workflow }}" \
              --annotation "github.run_id=${{ github.run_id }}" \
              ${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}:$tag
          done

  # ════════════════════════════════════════════════════════════════════════
  # DEPLOY PROD (Manual approval)
  # ════════════════════════════════════════════════════════════════════════
  deploy-prod:
    name: Deploy to Production
    runs-on: ubuntu-latest
    needs: [sign-release]
    environment: production
    if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')
    steps:
      - name: Deploy to Production VPS
        uses: appleboy/ssh-action@v1
        with:
          host: ${{ secrets.PROD_HOST }}
          username: ${{ secrets.PROD_USER }}
          key: ${{ secrets.PROD_SSH_KEY }}
          script: |
            cd /opt/homeserver-prod
            docker compose pull stremio-unified
            docker compose up -d stremio-unified
            sleep 20
            curl -f https://stremio.example.com/health/live || exit 1
      
      - name: Notify Deployment
        run: |
          curl -X POST ${{ secrets.SLACK_WEBHOOK }} \
            -H 'Content-Type: application/json' \
            -d '{"text":"🚀 Production deployed: ${{ github.ref_name }}"}'
```

---

### 3. `rollback.yml` — Rollback Manual

**Archivo:** `.github/workflows/rollback.yml`

```yaml
name: Rollback

on:
  workflow_dispatch:
    inputs:
      environment:
        description: 'Environment to rollback'
        required: true
        type: choice
        options: [staging, production]
      tag:
        description: 'Tag to rollback to (e.g., v1.2.2)'
        required: true
        type: string

env:
  REGISTRY: ghcr.io
  IMAGE_NAME: ${{ github.repository }}/homeserver-unified

jobs:
  rollback:
    name: Rollback ${{ github.event.inputs.environment }}
    runs-on: ubuntu-latest
    environment: ${{ github.event.inputs.environment }}
    steps:
      - name: Set target host
        id: host
        run: |
          if [ "${{ github.event.inputs.environment }}" = "production" ]; then
            echo "host=${{ secrets.PROD_HOST }}" >> $GITHUB_OUTPUT
            echo "user=${{ secrets.PROD_USER }}" >> $GITHUB_OUTPUT
            echo "key=${{ secrets.PROD_SSH_KEY }}" >> $GITHUB_OUTPUT
          else
            echo "host=${{ secrets.STAGING_HOST }}" >> $GITHUB_OUTPUT
            echo "user=${{ secrets.STAGING_USER }}" >> $GITHUB_OUTPUT
            echo "key=${{ secrets.STAGING_SSH_KEY }}" >> $GITHUB_OUTPUT
          fi
      
      - name: Rollback
        uses: appleboy/ssh-action@v1
        with:
          host: ${{ steps.host.outputs.host }}
          username: ${{ steps.host.outputs.user }}
          key: ${{ steps.host.outputs.key }}
          script: |
            cd /opt/homeserver-${{ github.event.inputs.environment }}
            docker compose pull stremio-unified
            docker tag ${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}:${{ github.event.inputs.tag }} ${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}:latest
            docker compose up -d stremio-unified
            sleep 15
            curl -f http://localhost:3334/health/live || exit 1
      
      - name: Notify Rollback
        run: |
          curl -X POST ${{ secrets.SLACK_WEBHOOK }} \
            -H 'Content-Type: application/json' \
            -d '{"text":"⏪ Rollback to ${{ github.event.inputs.tag }} in ${{ github.event.inputs.environment }}"}'
```

---

## 🔐 Secrets Requeridos (GitHub Settings → Secrets)

| Secret | Descripción | Dónde |
|--------|-------------|-------|
| `GHCR_TOKEN` | PAT con `write:packages`, `read:packages`, `delete:packages` | Repo/Org |
| `STAGING_HOST` | IP/hostname VPS staging | Repo/Org |
| `STAGING_USER` | Usuario SSH staging | Repo/Org |
| `STAGING_SSH_KEY` | Private key SSH staging (sin passphrase) | Repo/Org |
| `PROD_HOST` | IP/hostname VPS producción | Repo/Org |
| `PROD_USER` | Usuario SSH producción | Repo/Org |
| `PROD_SSH_KEY` | Private key SSH producción | Repo/Org |
| `SLACK_WEBHOOK` | Webhook Slack para notificaciones | Repo/Org |
| `CODECOV_TOKEN` | Token Codecov (opcional) | Repo/Org |

---

## 📦 Dependabot / Renovate

### `.github/dependabot.yml`
```yaml
version: 2
updates:
  # NPM dependencies
  - package-ecosystem: "npm"
    directory: ".build/stremio-unified"
    schedule:
      interval: "weekly"
      day: "monday"
      time: "06:00"
    open-pull-requests-limit: 10
    reviewers:
      - "tu-usuario"
    labels:
      - "dependencies"
      - "npm"
    commit-message:
      prefix: "chore(deps)"
    groups:
      dev-deps:
        patterns: ["*eslint*", "*jest*", "*prettier*", "*typescript*"]
        update-types: ["minor", "patch"]
  
  # Docker base images
  - package-ecosystem: "docker"
    directory: "/"
    schedule:
      interval: "weekly"
      day: "monday"
      time: "07:00"
    open-pull-requests-limit: 5
    labels:
      - "dependencies"
      - "docker"
  
  # GitHub Actions
  - package-ecosystem: "github-actions"
    directory: "/"
    schedule:
      interval: "weekly"
      day: "monday"
      time: "08:00"
    labels:
      - "dependencies"
      - "github-actions"
```

### `renovate.json` (Opcional, más potente)
```json
{
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "extends": ["config:recommended", ":disableRateLimiting"],
  "packageRules": [
    {
      "matchPackageNames": ["eslint", "jest", "prettier", "typescript"],
      "groupName": "devDependencies",
      "automerge": true,
      "automergeType": "pr"
    },
    {
      "matchPackageNames": ["node", "alpine"],
      "groupName": "baseImages",
      "automerge": false
    }
  ],
  "schedule": ["every monday at 06:00"],
  "timezone": "Europe/Madrid",
  "prConcurrentLimit": 10,
  "prHourlyLimit": 5
}
```

---

## 🏷️ Versionado y Tags

| Tipo | Tag | Imagen GHCR | Trigger |
|------|-----|-------------|---------|
| **Development** | `develop` | `:develop`, `:sha-<short>` | Push to `develop` |
| **Feature Branch** | `feature/*` | `:sha-<short>` | PR (no push) |
| **Release Candidate** | `vX.Y.Z-rc.N` | `:vX.Y.Z-rc.N` | Tag push |
| **Release** | `vX.Y.Z` | `:vX.Y.Z`, `:X.Y`, `:latest` | Tag push |
| **Hotfix** | `vX.Y.Z+1` | `:vX.Y.Z+1`, `:latest` | Tag push from `hotfix/*` |

---

## 🧪 Ejecución local (contingencia por billing)

GitHub Actions puede quedar bloqueado si la cuenta tiene un problema de
facturación (`The job was not started because your account is locked due to a
billing issue`). El workflow no se puede ejecutar hasta que GitHub Support
desbloquee la cuenta o se regularice el pago.

Mientras tanto, `scripts/ci-local.ps1` replica los jobs `secrets`, `verify` e
`image` del workflow:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\ci-local.ps1
powershell -ExecutionPolicy Bypass -File scripts\ci-local.ps1 -SkipImage
```

| Job CI | Equivalente local |
|--------|-------------------|
| `secrets` (gitleaks) | `docker run … gitleaks detect` dentro de WSL |
| `verify` (npm ci, lint, tests, audit) | npm en Windows + cobertura `lcov` |
| `image` (build + Trivy) | `docker build` + `aquasec/trivy image` dentro de WSL |

El job `publish` no se replica: requiere `GITHUB_TOKEN` y el registro GHCR.

**Ticket de soporte sugerido** (GitHub Support → Account/Billing):

> Our organization's Actions jobs fail immediately with "The job was not started
> because your account is locked due to a billing issue." We have no payment
> method on file for Actions and use only the free tier for a public repository.
> Please unlock the account or confirm which billing setting must be updated.

Cuando el CI real vuelva a correr, comparar el resultado con el último run
local antes de mergear.

---

## 📊 Métricas de Pipeline (SLO)

| Métrica | Objetivo | Alerta |
|---------|----------|--------|
| **CI Duration (PR)** | < 10 min | > 15 min |
| **CI Duration (master push)** | < 15 min | > 20 min |
| **Build Time** | < 3 min | > 5 min |
| **Test Time (total)** | < 5 min | > 8 min |
| **Scan Time** | < 2 min | > 3 min |
| **Deploy Staging** | < 3 min | > 5 min |
| **Deploy Prod** | < 5 min | > 10 min |
| **Rollback** | < 3 min | > 5 min |
| **Success Rate** | > 95% | < 90% |

---

## 🔗 Integración con Feature Breakdown

| Feature | Workflow Jobs Requeridos |
|---------|-------------------------|
| **F01** Security Cleanup | `lint`, `audit` (gitleaks) |
| **F02** Dockerize | `build`, `scan` |
| **F03** Config Server | `test:unit`, `test:integration`, `test:security` |
| **F04** Security Hardening | `test:security`, `scan` |
| **F05** CI/CD Base | Todos (este doc) |
| **F06** Contract Tests | `test:contract` |
| **F09** Backups | `deploy-staging` (test restore) |
| **F11** Config Panel | `test:e2e` (Playwright) |
| **F13** Metrics | `test:unit` (metrics) |
| **F15** Advanced CI/CD | `sbom`, `sign`, `release`, `rollback` |
| **F16** Load Testing | Job manual `load-test` en `release.yml` |

---

## 📋 Checklist Setup Inicial

- [ ] Crear `.github/workflows/ci.yml` (basado en template arriba)
- [ ] Crear `.github/workflows/release.yml`
- [ ] Crear `.github/workflows/rollback.yml`
- [ ] Crear `.github/dependabot.yml`
- [ ] Configurar secrets en GitHub (GHCR_TOKEN, SSH keys, etc.)
- [ ] Configurar **Branch Protection Rules**:
  - `master`: Require PR, 1 review, CI pass, signed commits
  - `develop`: Require PR, 1 review, CI pass
- [ ] Configurar **Environments**: `staging`, `production` (con approval en prod)
- [ ] Probar pipeline completo con PR de prueba
- [ ] Probar release tag `v0.1.0` → verificar imágenes en GHCR firmadas
- [ ] Probar rollback manual en staging

---

## 🔗 Referencias

- `docs/archive/09-Auditoria.md` — Sección 8.1 (Bloque 7: CI creado), Sección 11 (Checklist go-live)
- `docs/archive/10-Auditoria-2026-11-19.md` — Bloque 7 implementado
- `docs/planning/03-FEATURE-BREAKDOWN.md` — F05, F15
- `docs/planning/04-TEST-STRATEGY.md` — Jobs de test matrix
- `docs/planning/06-QUALITY-GATES.md` — Gates por fase