# Reindeer Rush

A 3D browser game built with **Three.js**, **React Three Fiber**, and modern JavaScript (ESM), bundled with **Vite**. Designed to deploy the web app on **Vercel** while hosting heavy 3D assets (models, textures, HDRIs, audio) locally during development and offloading them seamlessly to **Cloudflare R2** in production.

![Three.js](https://img.shields.io/badge/Three.js-0.187-000000?logo=threedotjs&logoColor=white)
![React Three Fiber](https://img.shields.io/badge/React%20Three%20Fiber-9.8-61DAFB?logo=react&logoColor=black)
![React](https://img.shields.io/badge/React-19.3-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-8.4-646CFF?logo=vite&logoColor=white)
![Zustand](https://img.shields.io/badge/Zustand-5.1-443E38)
![Oxlint](https://img.shields.io/badge/Oxlint-1.94-F7DF1E?logoColor=black)

> **Project Status:** Early Development — the repository is initialized with the 3D rendering stack, modular folder structure, R2-ready asset resolver, state management, build, and linting foundation. Core gameplay, 3D scenes, controls, and assets are actively in progress.

---

## Table of Contents

- [Overview](#overview)
- [Tech Stack](#tech-stack)
- [Features & Roadmap](#features--roadmap)
- [Prerequisites](#prerequisites)
- [Getting Started](#getting-started)
- [Available Scripts](#available-scripts)
- [Project Structure](#project-structure)
- [3D Assets & Cloudflare R2 Deployment (Vercel)](#3d-assets--cloudflare-r2-deployment-vercel)
- [Configuration & Tooling](#configuration--tooling)
- [Browser Support & WebGL](#browser-support--webgl)
- [Contributing](#contributing)
- [Useful Documentation](#useful-documentation)

---

## Overview

**Reindeer Rush** is a web-based 3D JavaScript game powered by [Three.js](https://threejs.org/) through [React Three Fiber](https://r3f.docs.pmnd.rs/) and [@react-three/drei](https://drei.docs.pmnd.rs/). It uses **Zustand** for lightweight, low-overhead game state management and **Vite** for fast local development with Hot Module Replacement (HMR) and optimized production bundles.

The viewport is preconfigured for full-screen WebGL rendering (`100vw × 100vh`, zero scrollbars, dark background), and heavy game media is cleanly isolated in `public/game-assets/` behind a single URL resolver (`src/config/assets.js`) so migrating models from local disk to Cloudflare R2 requires zero component code changes.

---

## Tech Stack

| Category | Package | Version | Role |
| --- | --- | --- | --- |
| **3D Engine** | `three` | `^0.187.0` | Core WebGL 3D graphics engine (scenes, cameras, meshes, lights, materials, animations) |
| **3D React Renderer** | `@react-three/fiber` | `^9.8.2` | Declarative React renderer for Three.js with frame-loop hooks (`useFrame`) |
| **3D Helpers** | `@react-three/drei` | `^10.7.9` | Ready-to-use Three.js abstractions (`useGLTF`, `useTexture`, controls, environments, shaders) |
| **UI Framework** | `react` / `react-dom` | `^19.3.1` | Component architecture for 3D scene composition and 2D HUD overlays |
| **State Management** | `zustand` | `^5.1.0` | Minimal store for game state (score, game phase, settings) accessible inside and outside React |
| **Build Tool** | `vite` & `@vitejs/plugin-react` | `^8.4.0` / `^6.3.0` | Fast ES module dev server, HMR, and production bundling |
| **Linter** | `oxlint` | `^1.94.0` | High-speed linter enforcing React Hooks and Fast Refresh best practices |

---

## Features & Roadmap

### Foundation Ready
- [x] Vite 8 + React 19 ES module project setup
- [x] Three.js (`three`), React Three Fiber (`@react-three/fiber`), and Drei (`@react-three/drei`) installed
- [x] Zustand (`zustand`) installed for game state management
- [x] Full-viewport, overflow-locked layout (`src/index.css`) ready for full-screen `<Canvas>` rendering
- [x] Modular game directory structure (`public/game-assets/`, `src/components/canvas/`, `src/scenes/`, `src/store/`, etc.)
- [x] Cloudflare R2-ready asset resolver (`src/config/assets.js`) and Vite build exclusion (`vite.config.js`)
- [x] Oxlint configured with `react` and `oxc` plugins

### Planned Gameplay & 3D Implementation
- [ ] **3D Scene & Canvas**: Main `<Canvas>` setup, lighting, skybox/winter environment, fog, and shadows
- [ ] **Player Character**: Reindeer 3D model, movement physics, animations, and responsive keyboard/touch controls
- [ ] **Core Game Loop**: Obstacles, collectibles, collision detection, progressive speed/difficulty scaling, and scoring
- [ ] **Camera System**: Smooth third-person follow camera and dynamic transitions
- [ ] **Game State & HUD**: Zustand store managing menu, playing, paused, and game-over states alongside HUD overlays
- [ ] **Audio & Polish**: Sound effects, background music, particle effects (snowfall/trails), and performance tuning

---

## Prerequisites

Make sure you have the following installed before running the project locally:

- **Node.js** (v20.19+ or v22.12+ recommended for Vite 8)
- **npm** (included with Node.js)
- A modern browser with **WebGL / WebGL2** enabled

---

## Getting Started

### 1. Clone the repository

```bash
git clone https://github.com/mistjs20/Reindeer-Rush.git
cd Reindeer-Rush
```

### 2. Install dependencies

```bash
npm install
```

### 3. Start the development server

```bash
npm run dev
```

Vite will print a local URL in your terminal (typically `http://localhost:5173`). Open it in your browser—changes in `src/` reload automatically with HMR.

### 4. Build and preview for production

```bash
npm run build
npm run preview
```

The optimized production bundle is emitted to `dist/`.

---

## Available Scripts

All scripts are defined in [`package.json`](./package.json):

| Command | Underlying Tool | Description |
| --- | --- | --- |
| `npm run dev` | `vite` | Starts the local development server with Hot Module Replacement |
| `npm run build` | `vite build` | Bundles the application for production into `dist/` |
| `npm run preview` | `vite preview` | Serves the production build from `dist/` locally for verification |
| `npm run lint` | `oxlint` | Runs static analysis across the codebase using `.oxlintrc.json` |
| `npm run export-models` | Blender CLI (`scripts/export-blender-assets.py`) | Exports `santa.glb`, `grinch.glb`, `reindeer-sleigh.glb`, `environment.glb` (Draco) and `src/config/toonPalette.json` from `assets/*.blend` |

---

## Project Structure

```text
Reindeer-Rush/
├── public/
│   ├── favicon.svg              # Site icon served at /favicon.svg (always stays on Vercel)
│   └── game-assets/             # Local mirror of your future Cloudflare R2 bucket root
│       ├── models/              # 3D models (.glb, .gltf) — e.g. reindeer.glb, pine-tree.glb
│       ├── textures/            # PBR textures (.webp, .png, .ktx2)
│       ├── hdri/                # Environment lighting maps (.hdr, .exr)
│       └── audio/               # Sound effects and background music (.mp3, .ogg, .wav)
├── src/
│   ├── components/
│   │   ├── canvas/              # 3D components rendered inside <Canvas> (Reindeer, Track, Props)
│   │   └── ui/                  # 2D HTML/CSS HUD overlays (Menu, Score, Pause, Game Over)
│   ├── config/
│   │   └── assets.js            # Central asset URL resolver (local /game-assets vs Cloudflare R2)
│   ├── hooks/                   # Custom React / R3F hooks (input, audio, collisions)
│   ├── scenes/                  # Top-level Three.js scenes and camera rigs
│   ├── store/                   # Zustand stores for game state
│   ├── utils/                   # Math helpers, procedural generation, and game constants
│   ├── App.jsx                  # Root application component
│   ├── index.css                # Global reset and full-viewport dark canvas styling
│   └── main.jsx                 # React DOM mount point (React StrictMode)
├── .env.example                 # Environment variable template (VITE_ASSET_BASE_URL)
├── .gitignore                   # Ignored files (with optional R2 binary ignore block)
├── .oxlintrc.json               # Oxlint plugin and rule configuration
├── .vercelignore                # Optional exclusion of public/game-assets for Vercel CLI deploys
├── index.html                   # HTML entry document mounting #root and /src/main.jsx
├── package.json                 # Project metadata, dependencies, and npm scripts
├── package-lock.json            # Locked dependency tree
├── vite.config.js               # Vite config (auto-excludes dist/game-assets when using R2)
└── README.md                    # Project documentation
```

> **Why `public/game-assets/` instead of `public/assets/`?**
> Vite outputs its own hashed JavaScript and CSS bundles into `dist/assets/`. Keeping 3D models and media inside `public/game-assets/` prevents path collisions with Vite's bundle output and lets you mirror or exclude the entire heavy-media directory cleanly.

---

## 3D Assets & Cloudflare R2 Deployment (Vercel)

### Adding & Loading 3D Models Locally

1. Drop your `.glb` (recommended over multi-file `.gltf`) into `public/game-assets/models/` — for example `public/game-assets/models/reindeer.glb`. You can also nest subfolders like `models/characters/reindeer.glb`.
2. Register the path in [`src/config/assets.js`](./src/config/assets.js) or resolve it directly with `getAssetUrl()`:

```jsx
import { useGLTF } from '@react-three/drei'
import { getAssetUrl } from '../config/assets'

const REINDEER_MODEL_URL = getAssetUrl('models/reindeer.glb')

export function Reindeer(props) {
  const { scene } = useGLTF(REINDEER_MODEL_URL)
  return <primitive object={scene} {...props} />
}

useGLTF.preload(REINDEER_MODEL_URL)
```

How `getAssetUrl('models/reindeer.glb')` resolves:

| Environment | `VITE_ASSET_BASE_URL` | Resolved URL |
| --- | --- | --- |
| Local dev / default | *(unset)* | `/game-assets/models/reindeer.glb` |
| Vercel + Cloudflare R2 | `https://assets.yourdomain.com` | `https://assets.yourdomain.com/models/reindeer.glb` |

### Migrating Large Assets to Cloudflare R2 (Zero Code Changes)

When your site is ready to deploy on **Vercel** and you want large `.glb`/texture/audio files served from **Cloudflare R2**:

1. **Create an R2 bucket** in the Cloudflare Dashboard (e.g., `reindeer-rush-assets`) and connect a **Custom Domain** (e.g., `https://assets.yourdomain.com`, recommended for Cloudflare edge caching) or enable public `r2.dev` access.
2. **Upload the contents of `public/game-assets/`** to the **root** of your R2 bucket so the bucket paths are `models/...`, `textures/...`, `hdri/...`, and `audio/...`:
   ```bash
   # Example using rclone (with an "r2" remote configured)
   rclone sync public/game-assets r2:reindeer-rush-assets --exclude ".gitkeep"
   ```
3. **Configure CORS on the R2 bucket** (required so Three.js `GLTFLoader` / `TextureLoader` can fetch models and textures from your Vercel domain):
   ```json
   [
     {
       "AllowedOrigins": [
         "http://localhost:5173",
         "https://your-project.vercel.app",
         "https://yourdomain.com"
       ],
       "AllowedMethods": ["GET", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag", "Content-Length"],
       "MaxAgeSeconds": 86400
     }
   ]
   ```
4. **Set the environment variable in Vercel**:
   In **Vercel Project Settings → Environment Variables**, add:
   ```text
   VITE_ASSET_BASE_URL=https://assets.yourdomain.com
   ```
   *(You can also test R2 locally by creating a git-ignored `.env.local` with the same variable.)*
5. **Automatic Vercel build cleanup**:
   Whenever `VITE_ASSET_BASE_URL` is set during `npm run build`, [`vite.config.js`](./vite.config.js) automatically removes `dist/game-assets` from the build output so Vercel only deploys your lightweight app code and `favicon.svg`.
6. **Optional cleanup for large binaries**:
   - Uncomment `public/game-assets` in [`.vercelignore`](./.vercelignore) to skip uploading the local folder during Vercel CLI deployments.
   - Uncomment the `public/game-assets/**/*` block in [`.gitignore`](./.gitignore) once your large `.glb` files live in R2 so they don't bloat Git history.

---

## Configuration & Tooling

- **ES Modules (`"type": "module"`)**: Configured in `package.json` for native ESM syntax across source and config files.
- **Vite (`vite.config.js`)**: Uses `@vitejs/plugin-react` for JSX transform and React Fast Refresh, plus a build-time hook that excludes `dist/game-assets` whenever `VITE_ASSET_BASE_URL` is set.
- **Linting (`.oxlintrc.json`)**:
  - Enabled plugins: `react`, `oxc`
  - `react/rules-of-hooks`: `error` — enforces valid React hook usage
  - `react/only-export-components`: `warn` (with `allowConstantExport: true`) — preserves reliable Fast Refresh behavior
- **Viewport Styling (`src/index.css`)**: Locks `html`, `body`, and `#root` to `100vw × 100vh` with `overflow: hidden` and a `#000` background so a Three.js canvas fills the screen cleanly without scrollbars.

---

## Browser Support & WebGL

Because Reindeer Rush renders with Three.js over WebGL:

- Use an up-to-date desktop or mobile browser (**Chrome**, **Firefox**, **Safari**, or **Edge**).
- Ensure **Hardware Acceleration** is enabled in browser settings for smooth 60 FPS performance.
- Prefer Draco- or Meshopt-compressed `.glb` models and `.webp` / `.ktx2` textures to minimize R2 download size and initial scene load times.
- For optimal React Three Fiber performance during development, prefer updating per-frame transforms inside `useFrame` via refs and reading transient game state directly from Zustand (`useStore.getState()`) rather than triggering React re-renders every frame.

---

## Contributing

1. Fork the repository or create a feature branch:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. Make your changes and verify both linting and the production build pass:
   ```bash
   npm run lint
   npm run build
   ```
3. Commit your changes with clear, descriptive messages and open a Pull Request.

---

## Useful Documentation

- [Three.js Documentation](https://threejs.org/docs/)
- [React Three Fiber Documentation](https://r3f.docs.pmnd.rs/)
- [@react-three/drei Documentation](https://drei.docs.pmnd.rs/)
- [Zustand Documentation](https://zustand.docs.pmnd.rs/)
- [Cloudflare R2 Documentation](https://developers.cloudflare.com/r2/)
- [Vercel Vite Deployment Docs](https://vercel.com/docs/frameworks/vite)
- [Vite Documentation](https://vite.dev/)
- [Oxlint Documentation](https://oxc.rs/docs/guide/usage/linter.html)
