# 🌐 CDN Publishing & CI/CD Pipeline Documentation

> Complete guide to building, versioning, publishing, and automating CDN delivery for **Arch Email Editor** into the **Archunity / Mailcraft** web platform.

---

## 📑 Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [CDN Directory & Versioning Structure](#2-cdn-directory--versioning-structure)
3. [How to Consume the Editor from CDN](#3-how-to-consume-the-editor-from-cdn)
   - [Pinned Semver Release (Recommended for Production)](#pinned-semver-release-recommended-for-production)
   - [Major Version Channel (Auto-updates Non-Breaking Fixes)](#major-version-channel-auto-updates-non-breaking-fixes)
   - [Latest Release (Always Bleeding Edge)](#latest-release-always-bleeding-edge)
   - [ESM Import (Modern Frontend Frameworks)](#esm-import-modern-frontend-frameworks)
4. [Local Publishing Workflow](#4-local-publishing-workflow)
   - [Default Local Publish](#default-local-publish)
   - [Publishing a Specific Version](#publishing-a-specific-version)
   - [Custom Archunity Directory Path](#custom-archunity-directory-path)
5. [Automated CI/CD Pipeline (GitHub Actions)](#5-automated-cicd-pipeline-github-actions)
   - [Workflow Triggers](#workflow-triggers)
   - [Pipeline Stages](#pipeline-stages)
   - [End-to-End Server Deployment Flow](#end-to-end-server-deployment-flow)
   - [GitHub Secret Setup (`ARCHUNITY_DEPLOY_TOKEN`)](#github-secret-setup-archunity_deploy_token)
6. [Version Registry & Metadata API](#6-version-registry--metadata-api)
7. [Verification & Health Checks](#7-verification--health-checks)

---

## 1. Architecture Overview

```mermaid
flowchart LR
    A["arch-email-editor (Core Engine Repo)"] -->|"git push origin main / tag"| B["GitHub Actions CI/CD"]
    B -->|"1. Vitest Suite (222 tests)"| C{"Pass?"}
    C -->|Yes| D["2. Vite Build & Typegen"]
    D -->|"3. scripts/publish-cdn.js"| E["Generate Versioned CDN Assets (cdn-dist/)"]
    E -->|"4. Direct SSH / Rsync"| F["EC2 Production Server (/home/ubuntu/archunity/public/cdn/editor)"]
    F -->|"5. Public Web / CDN"| G["Live Users & Embeds"]
```

The **Arch Email Editor** is a standalone repository completely independent from the web application repo. Its CI/CD pipeline builds the engine and deploys the compiled, versioned bundles **directly to the production server** (`/home/ubuntu/archunity/public/cdn/editor/`) over secure SSH/rsync. No cross-repository git tokens or commits into the web app repository are required.

---

## 2. CDN Directory & Versioning Structure

Every release publishes files into three version channels inside `archunity/public/cdn/editor/`:

```
archunity/public/cdn/editor/
│
├── versions.json                         # Global registry listing all available versions
│
├── v1.0.0/                               # Pinned exact SemVer release
│   ├── editor.js                         # Standard ESM bundle
│   ├── editor.umd.js                     # Self-contained UMD bundle for <script> tags
│   ├── editor.css                        # Editor stylesheet
│   ├── arch-email-editor.js              # Original filename alias
│   ├── arch-email-editor.umd.js          # Original filename alias
│   ├── arch-email-editor.css             # Original filename alias
│   ├── index-*.js                        # Code-split chunks (if ESM dynamic imports exist)
│   └── metadata.json                     # Release timestamp and file manifest
│
├── v1/                                   # Major version channel (mirrors latest v1.x.x)
│   ├── editor.js
│   ├── editor.umd.js
│   ├── editor.css
│   └── metadata.json
│
└── latest/                               # Bleeding-edge channel (mirrors newest release)
    ├── editor.js
    ├── editor.umd.js
    ├── editor.css
    └── metadata.json
```

In addition, backwards-compatible mirrors are automatically maintained for internal web views:
- `archunity/public/assets/common/vendor/editor/` (used by Mailcraft's internal blade views)
- `archunity/public/sdk/v1/` and `archunity/public/sdk/latest/` (used by legacy dashboard snippets)

---

## 3. How to Consume the Editor from CDN

### Pinned Semver Release (Recommended for Production)
Pinning to an exact version prevents third-party breaking changes:

```html
<!-- Stylesheet -->
<link rel="stylesheet" href="https://mailcraft.io/cdn/editor/v1.0.0/editor.css" />

<!-- Editor Mount Target -->
<div id="mailcraft-editor" style="height: 800px; width: 100%;"></div>

<!-- Editor Runtime (UMD) -->
<script src="https://mailcraft.io/cdn/editor/v1.0.0/editor.umd.js"></script>
<script>
  const editor = ArchEmailEditor.create({
    element: '#mailcraft-editor',
    theme: 'light',
    onSave: (payload) => {
      console.log('Exported HTML:', payload.html);
      console.log('Design JSON:', payload.json);
    }
  });
</script>
```

### Major Version Channel (Auto-updates Non-Breaking Fixes)
Receive non-breaking bug fixes and features within the `v1.x` series:

```html
<link rel="stylesheet" href="https://mailcraft.io/cdn/editor/v1/editor.css" />
<script src="https://mailcraft.io/cdn/editor/v1/editor.umd.js"></script>
```

### Latest Release (Always Bleeding Edge)

```html
<link rel="stylesheet" href="https://mailcraft.io/cdn/editor/latest/editor.css" />
<script src="https://mailcraft.io/cdn/editor/latest/editor.umd.js"></script>
```

### ESM Import (Modern Frontend Frameworks)

```javascript
import { ArchEmailEditor } from 'https://mailcraft.io/cdn/editor/v1.0.0/editor.js';

const editor = ArchEmailEditor.create({
  element: document.getElementById('mailcraft-editor')
});
```

---

## 4. Local Publishing Workflow

When developing locally with both repositories cloned side-by-side:
```
Developement/
├── arch-email-editor/
└── archunity/
```

### Default Local Publish
Builds the project and publishes the version defined in `arch-email-editor/package.json`:

```bash
cd /path/to/arch-email-editor
npm run build:publish
```

If you already ran `npm run build` and only want to copy the distribution files:
```bash
npm run publish:cdn
```

### Publishing a Specific Version
You can pass an explicit version override:

```bash
npm run publish:cdn -- --version=1.2.0
# OR via environment variable:
VERSION=1.2.0 npm run publish:cdn
```

### Custom Archunity Directory Path
If your `archunity` directory is located elsewhere:

```bash
ARCHUNITY_PATH="/custom/path/to/archunity" npm run build:publish
```

---

## 5. Automated CI/CD Pipeline (GitHub Actions)

The workflow file is located at [`.github/workflows/cdn-deploy.yml`](../.github/workflows/cdn-deploy.yml).

### Workflow Triggers
The pipeline triggers automatically on:
1. **Push to `main` branch**: Every commit pushed to `main` builds and publishes to CDN.
2. **Git Version Tags**: Pushing a tag formatted as `v*` (e.g. `git tag v1.0.1 && git push origin v1.0.1`) publishes that specific semver folder.
3. **Manual Trigger (`workflow_dispatch`)**: Can be triggered manually from the GitHub Actions tab with an optional version input.

### Pipeline Stages

1. **Job: `test`**
   - Runs on `ubuntu-latest`.
   - Runs `npm ci`.
   - Executes Vitest test suite (`npm test`). **Deployment halts if any test fails.**

2. **Job: `publish-cdn` (Depends on `test`)**
   - Checks out `arch-email-editor`.
   - Checks out `dwipsarker2001/archunity` on `main`.
   - Compiles distribution artifacts (`npm run build`).
   - Executes `node scripts/publish-cdn.js`.
   - Commits modified or new CDN files with message:
     ```
     chore(cdn): publish arch-email-editor <version>
     ```
   - Pushes commit to `dwipsarker2001/archunity` on `main`.

### End-to-End Server Deployment Flow
When `arch-email-editor` pushes the CDN commit to `archunity`:
1. `archunity`'s GitHub Action (`.github/workflows/deploy.yml`) is automatically triggered.
2. It runs `archunity` tests, connects via SSH to the EC2 server (`/home/ubuntu/archunity`), and runs `git fetch origin main && git reset --hard origin/main`.
3. The new CDN assets in `public/cdn/editor/` are immediately live on the production website.

### GitHub Secrets Setup (Direct Server SSH)

To allow GitHub Actions in `arch-email-editor` to deploy directly to your EC2 server, configure the same SSH secrets used for deployment:

1. In the **`arch-email-editor`** repository on GitHub:
   - Navigate to **Settings** → **Secrets and variables** → **Actions**.
   - Click **New repository secret**.
2. Add the following secrets:
   - `SERVER_HOST`: The public IP or hostname of your EC2 server.
   - `SERVER_USER`: The SSH username (e.g., `ubuntu`).
   - `SERVER_SSH_KEY`: The private SSH key used to access your EC2 server.
   - `SERVER_PORT`: *(Optional)* SSH port, defaults to `22`.

---

## 6. Version Registry & Metadata API

### `versions.json`
Every publish updates `archunity/public/cdn/editor/versions.json`:

```json
{
  "latest": "v1.0.0",
  "versions": [
    "v1.0.0"
  ],
  "updated_at": "2026-11-12T03:05:36.834Z"
}
```

External tools or dashboards can fetch this file at runtime to dynamically populate version dropdowns or check for newer updates.

### `metadata.json` (Per Version)
Each version folder (`v1.0.0/metadata.json`) includes:

```json
{
  "name": "arch-email-editor",
  "version": "v1.0.0",
  "major": "v1",
  "published_at": "2026-11-12T03:05:36.834Z",
  "files": {
    "css": ["editor.css", "arch-email-editor.css"],
    "umd": ["editor.umd.js", "arch-email-editor.umd.js"],
    "esm": ["editor.js", "arch-email-editor.js"]
  }
}
```

---

## 7. Verification & Health Checks

You can verify that the CDN endpoints are working locally or on production using `curl`:

```bash
# 1. Check HTTP Status (expect HTTP/1.1 200 OK)
curl -I http://mailcraft.localhost:8000/cdn/editor/v1.0.0/editor.js
curl -I http://mailcraft.localhost:8000/cdn/editor/latest/editor.css

# 2. Check Version Registry
curl -s http://mailcraft.localhost:8000/cdn/editor/versions.json

# 3. Check Production URL (once deployed)
curl -I https://mailcraft.io/cdn/editor/latest/editor.js
```
