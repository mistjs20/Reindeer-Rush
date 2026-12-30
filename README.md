# Reindeer Rush

A stylized 3D endless holiday runner built with **Three.js**, **React Three Fiber**, and **Vite**.

**Play live:** [https://reindeer-rush.mistjs.com/](https://reindeer-rush.mistjs.com/)

![Three.js](https://img.shields.io/badge/Three.js-0.187-000000?logo=threedotjs&logoColor=white)
![React Three Fiber](https://img.shields.io/badge/React%20Three%20Fiber-9.8-61DAFB?logo=react&logoColor=black)
![React](https://img.shields.io/badge/React-19.3-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-8.4-646CFF?logo=vite&logoColor=white)
![Zustand](https://img.shields.io/badge/Zustand-5.1-443E38)

---

## About the Game

The Grinch sneaks up outside Yuki Cafe and steals Santa's reindeer sleigh. Sprint through snowy, lantern-lit Japanese-inspired winter nights across three lanes, recover spilled presents, and dodge oncoming traffic, commuter trains, and winter canals as the chase accelerates.

### Biomes
Runs seamlessly transition across **8 modular winter biomes** using a shuffle-bag deck so every zone appears before repeating:

- **Yuki City** — Lantern-lit storefronts, streetlamps, and snowy urban avenues
- **Metro Line** — Elevated curving commuter viaducts with passing overhead trains
- **Bamboo Grove** — Snow-dusted bamboo corridors and wooden fences
- **Winter Bridge** — Lantern-arched river crossings
- **Winter Canal** — Wide stone masonry canals with drifting Yakatabune houseboats
- **Snowy Park** — Illuminated winter parklands
- **Torii Shrine** — Downhill shrine gates beneath an animated aurora sky
- **Rail Crossing** — Flashing level-crossing transitions with ground commuter trains

---

## Gameplay & Controls

- **Collect Gifts**: Catch presents spilling from the fleeing sleigh to rack up points and chain **Golden Streaks**; best scores, distances, and combos persist locally.
- **Dodge Traffic**: Watch lane warning alerts for oncoming taxis, kei trucks, delivery vans, scooters, and street carts. The reindeer sleigh automatically weaves into safe lanes ahead, giving an early visual cue.
- **Vault Trains**: At flashing rail crossings, use a **mid-air double jump** to clear or run across the roof of passing commuter trains.
- **Cross the Canal**: Hop onto drifting illuminated Yakatabune boats to clear the Winter Canal without falling into the water.
- **Progressive Speed**: Chase speed scales smoothly with distance and enters endless overdrive on deep runs.

| Action | Desktop (Keyboard) | Mobile (Touch) |
| --- | --- | --- |
| **Switch Lanes** | `↑` / `↓` or `W` / `S` | Swipe Up / Down |
| **Single Jump** | `Space` | Tap |
| **Mid-Air Double Jump** | `Space` × 2 | Double-Tap |
| **Fast-Fall Drop** | `Shift` or `C` | — |
| **Pause / Settings** | `Esc` or `P` | HUD Pause Button |

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **3D Rendering** | `three`, `@react-three/fiber`, `@react-three/drei` |
| **Post-Processing** | `@react-three/postprocessing`, `postprocessing` (selective HDR Bloom & tone mapping) |
| **UI & State** | `react` 19, `zustand` (persistent settings & records via `localStorage`) |
| **Audio** | Custom Web Audio API engine (adaptive BGM, biome ambience, spatialized SFX) |
| **Assets** | Draco-compressed `.glb` models, `.m4a` audio |
| **Build & Lint** | `vite` 8 (Rolldown), `oxlint` |

---

## Optimizations

- **Draw-Call & Geometry Batching**: Biome tile prefabs are merged per material via `mergeGeometries`, repeated sleigh gifts render through GPU `THREE.InstancedMesh`, and dynamic crossing/canal lighting is multiplexed onto a single shared point-light bus.
- **Zero-Allocation Game Loop**: Distance, speed ramps, continuous road/slope elevation, overhead ceiling clearances, and traffic choreography run inside `useFrame` with pre-allocated mutable refs — avoiding per-frame React re-renders and GC pauses.
- **GPU Shaders & Selective Bloom**: Snowfall drifts entirely in a custom vertex shader (`WinterSnowfall`), and custom cel-shaded materials keep non-emissive surfaces below the HDR luminance threshold so Kawase mipmap bloom only halos genuine light sources.
- **Progressive Asset Loading**: Only core models and **Yuki City** decode at startup behind a smooth boot curtain; remaining biome `.glb` files stream and decode lazily in the background, and audio preloading is deferred so WebGL startup gets full priority.
- **Adaptive Hardware Scaling**: Automatic device tiering (`low`, `medium`, `high`, `ultra`) scales DPR, MSAA, bloom mip levels/resolution, and particle counts, paired with responsive camera framing for desktop, mobile portrait, and mobile landscape viewports.
- **Bundle & CDN Splitting**: Vite splits `three`, React Three Fiber/post-processing, and React into separate cached vendor chunks (`vite.config.js`), and supports offloading `public/game-assets/` to an external CDN/R2 bucket via `VITE_ASSET_BASE_URL`.

---

## Run Locally

### Prerequisites
- **Node.js** v20.19+ (or v22.12+) and **npm**
- A browser with WebGL / WebGL2 hardware acceleration

### Setup & Commands

```bash
git clone https://github.com/mistjs20/Reindeer-Rush.git
cd Reindeer-Rush
npm install
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`).

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server with HMR |
| `npm run build` | Build production bundle into `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run `oxlint` static checks |

> **Optional external asset CDN:** Set `VITE_ASSET_BASE_URL` (see [`.env.example`](./.env.example)) to serve `models/`, `textures/`, `hdri/`, and `audio/` from an external bucket; `vite.config.js` automatically strips duplicate `dist/game-assets/` files during `npm run build`.

---

## Project Structure

```text
Reindeer-Rush/
├── public/
│   ├── draco/                  # Draco WASM/JS mesh decoder
│   └── game-assets/            # Draco .glb models (characters, vehicles, 8 biomes) & .m4a audio
├── src/
│   ├── audio/                  # Web Audio bus, sample bank, adaptive music, ambience & SFX engines
│   ├── components/
│   │   ├── canvas/             # 3D systems (Santa, Grinch, Sleigh, Environment, Traffic, Trains, Boats, Snow, Sky)
│   │   └── ui/                 # HUD, Main Menu, How to Play, Options, Pause, Game Over & FPS counter
│   ├── config/                 # Asset URL resolver, biome registry/layouts, toon palette & intro cutscene
│   ├── hooks/                  # Model animation controller
│   ├── scenes/                 # Main 3D scene composition, camera rig & post-processing pipeline
│   ├── store/                  # Zustand settings, graphics presets & persistent high-score store
│   ├── styles/                 # Stylized toon UI stylesheet
│   └── utils/                  # Traffic director, toon material factory, device profiler & sound facade
├── vite.config.js              # Vendor chunk splitting & optional CDN asset exclusion
└── package.json
```
