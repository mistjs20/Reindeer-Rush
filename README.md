# Reindeer Rush

A 3D browser game built with **Three.js**, **React Three Fiber**, and modern JavaScript (ESM), bundled with **Vite**.

![Three.js](https://img.shields.io/badge/Three.js-0.187-000000?logo=threedotjs&logoColor=white)
![React Three Fiber](https://img.shields.io/badge/React%20Three%20Fiber-9.8-61DAFB?logo=react&logoColor=black)
![React](https://img.shields.io/badge/React-19.3-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-8.4-646CFF?logo=vite&logoColor=white)
![Zustand](https://img.shields.io/badge/Zustand-5.1-443E38)
![Oxlint](https://img.shields.io/badge/Oxlint-1.94-F7DF1E?logoColor=black)

> **Project Status:** Early Development — the repository is initialized with the full 3D rendering, state management, build, and linting foundation. Core gameplay, 3D scenes, controls, and assets are actively in progress.

---

## Table of Contents

- [Overview](#overview)
- [Tech Stack](#tech-stack)
- [Features & Roadmap](#features--roadmap)
- [Prerequisites](#prerequisites)
- [Getting Started](#getting-started)
- [Available Scripts](#available-scripts)
- [Project Structure](#project-structure)
- [Configuration & Tooling](#configuration--tooling)
- [Browser Support & WebGL](#browser-support--webgl)
- [Contributing](#contributing)
- [Useful Documentation](#useful-documentation)

---

## Overview

**Reindeer Rush** is a web-based 3D JavaScript game powered by [Three.js](https://threejs.org/) through [React Three Fiber](https://r3f.docs.pmnd.rs/) and [@react-three/drei](https://drei.docs.pmnd.rs/). It uses **Zustand** for lightweight, low-overhead game state management and **Vite** for fast local development with Hot Module Replacement (HMR) and optimized production bundles.

The viewport is preconfigured for full-screen WebGL rendering (`100vw × 100vh`, zero scrollbars, dark background), providing a clean canvas foundation for 3D gameplay and HUD overlays.

---

## Tech Stack

| Category              | Package                         | Version             | Role                                                                                           |
| --------------------- | ------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------- |
| **3D Engine**         | `three`                         | `^0.187.0`          | Core WebGL 3D graphics engine (scenes, cameras, meshes, lights, materials, animations)         |
| **3D React Renderer** | `@react-three/fiber`            | `^9.8.2`            | Declarative React renderer for Three.js with frame-loop hooks (`useFrame`)                     |
| **3D Helpers**        | `@react-three/drei`             | `^10.7.9`           | Ready-to-use Three.js abstractions (controls, loaders, environments, effects, shaders)         |
| **UI Framework**      | `react` / `react-dom`           | `^19.3.1`           | Component architecture for 3D scene composition and 2D HUD overlays                            |
| **State Management**  | `zustand`                       | `^5.1.0`            | Minimal store for game state (score, game phase, settings) accessible inside and outside React |
| **Build Tool**        | `vite` & `@vitejs/plugin-react` | `^8.4.0` / `^6.3.0` | Fast ES module dev server, HMR, and production bundling                                        |
| **Linter**            | `oxlint`                        | `^1.94.0`           | High-speed linter enforcing React Hooks and Fast Refresh best practices                        |

---

## Features & Roadmap

### Foundation Ready

- [x] Vite 8 + React 19 ES module project setup
- [x] Three.js (`three`), React Three Fiber (`@react-three/fiber`), and Drei (`@react-three/drei`) installed
- [x] Zustand (`zustand`) installed for game state management
- [x] Full-viewport, overflow-locked layout (`src/index.css`) ready for full-screen `<Canvas>` rendering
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

| Command           | Underlying Tool | Description                                                       |
| ----------------- | --------------- | ----------------------------------------------------------------- |
| `npm run dev`     | `vite`          | Starts the local development server with Hot Module Replacement   |
| `npm run build`   | `vite build`    | Bundles the application for production into `dist/`               |
| `npm run preview` | `vite preview`  | Serves the production build from `dist/` locally for verification |
| `npm run lint`    | `oxlint`        | Runs static analysis across the codebase using `.oxlintrc.json`   |

---

## Project Structure

```text
Reindeer-Rush/
├── public/
│   └── favicon.svg        # Static site icon served at /favicon.svg
├── src/
│   ├── App.jsx            # Root application component (entry point for the 3D Canvas & UI)
│   ├── index.css          # Global reset and full-viewport dark canvas styling
│   └── main.jsx           # React DOM mount point (React StrictMode)
├── .gitignore             # Ignored build artifacts, dependencies, and editor files
├── .oxlintrc.json         # Oxlint plugin and rule configuration
├── index.html             # HTML entry document mounting #root and /src/main.jsx
├── package.json           # Project metadata, dependencies, and npm scripts
├── package-lock.json      # Locked dependency tree
├── vite.config.js         # Vite configuration with @vitejs/plugin-react
└── README.md              # Project documentation
```

### Suggested Structure as the Game Grows

When expanding the game, keeping 3D rendering, state, and assets modular helps maintain frame-rate performance and readability:

```text
src/
├── components/            # 3D entities (Reindeer, Obstacles, Track, Environment) & 2D HUD overlays
├── scenes/                # Top-level Three.js / R3F scenes and camera rigs
├── store/                 # Zustand game state store (score, phase, controls, audio settings)
├── hooks/                 # Custom input, collision, and animation hooks
└── utils/                 # Math helpers, procedural generation, and constants
public/
├── models/                # .glb / .gltf 3D models
├── textures/              # PBR textures and environment maps
└── audio/                 # Sound effects and music
```

---

## Configuration & Tooling

- **ES Modules (`"type": "module"`)**: Configured in `package.json` for native ESM syntax across source and config files.
- **Vite (`vite.config.js`)**: Configured with `@vitejs/plugin-react` for JSX transform and React Fast Refresh.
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
- [Vite Documentation](https://vite.dev/)
- [Oxlint Documentation](https://oxc.rs/docs/guide/usage/linter.html)
