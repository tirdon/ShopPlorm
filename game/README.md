# ShopPlorm Shift

A 3D browser game where you work a shift as a store employee at PlormMart. Ring up shoppers at the till, restock shelves, receive deliveries, raise purchase orders, repair freezers through maintenance work orders, close IT tickets, handle returns at the service desk, and get graded on a till-receipt performance review at closing time.

The systems you use: **POS**, **WMS** (stock), **Purchasing**, **CMMS** (maintenance), **ITSM** (IT service), **CRM** (service desk), **HR** and company **mail**, all on an in-game handheld called PlormOS. Version 2 adds the back office: an **accounting** ledger, **finance**, full **procure-to-pay** and live **commodity and stock markets**, with the market, risk and demand simulations running as **WebGPU compute** shaders.

The full design (systems, tuning numbers, progression, architecture, build status) is in [GDD.md](GDD.md).

## Run it

You need [Bun](https://bun.sh) 1.3 or later.

```sh
cd game
bun install
bun run dev        # http://localhost:3000, rebuilds on save
```

| Command | What it does |
|---|---|
| `bun run dev` | Dev server with hot reload (`PORT=8080 bun run dev` to change the port). |
| `bun run build` | Bundles the game and three.js into `dist/`, which works offline from any static server. |
| `bun run build:hosted` | Bundles into `dist-hosted/` without three.js, which loads from jsDelivr instead. Smaller, for hosted copies. |
| `bun run preview` | Serves `dist/` at <http://localhost:4173> (`bun scripts/serve.ts dist-hosted` for the other build). |
| `bun test` | Runs the unit tests. |
| `bun run typecheck` | Type-checks the TypeScript code. |

Browsers do not run the game from `file://`; use the dev server or serve a build.

### Graphics

The store is drawn with three.js `WebGPURenderer`. It uses **WebGPU** where the browser offers it and can draw with it, and falls back to **WebGL 2** otherwise. The game checks this at start-up, because some drivers offer WebGPU but cannot present it. For testing, `?webgpu` skips the check and `?webgl2` forces WebGL 2.

## How to play

- **Start Day 1: onboarding** walks you through every system, one step at a time. **Quick shift** drops you into a busy day without touching your career.
- Your shift runs 08:50 to 17:00. One real second is one store minute; time slows to a quarter while a screen is open.
- Floating tags over the store show what needs you. Click a tag (or use **Show me** on the guide card) to walk there.
- Clock out after 17:00 for your review. Better reviews earn XP, promotions, higher wages and perks.

| Action | Keyboard and mouse | Touch |
|---|---|---|
| Walk | WASD / arrow keys, or click the floor | Joystick, or tap the floor |
| Use the thing in front of you | E or Space, or click it | Use button |
| PlormOS handheld | Tab | PlormOS button |
| Camera | Q / R, right-drag, mouse wheel | Drag, pinch |
| Pause / fast-forward | P / F | Clock buttons |
| Close a screen, pause menu | Esc | ✕ |

Progress (day, XP, level, certificates) is saved in your browser's local storage. **Reset career** is on the title screen.

## Project layout

```
index.html        page shell and loading screen
css/game.css      interface styles
scripts/          Bun scripts: dev server, build, static preview server
src/main.js       boot, shift lifecycle and frame loop
src/core/         game state, event bus, procedural audio, seeded RNG, helpers
src/data/         catalog (products, assets, IT items, staff, policy, levels) and store layout
src/systems/      pos, inventory, procurement, cmms, itsm, crm, hr, mail, shopper, director, guide, review
src/world/        three.js scene and renderer, store builder, models, navigation, player, customers, staff, floating tags
src/ui/           HUD, PlormOS apps, station screens, interactions, input, title and review screens
tests/            bun test suites
```

## Testing hook

Open the page with `?debug` (for example `http://localhost:3000/?debug`) to expose `window.ShopPlorm` in the console:

- `ShopPlorm.G`: the live shift state (set `ShopPlorm.G.speed = 10` to fast-forward).
- `ShopPlorm.gpu`: which graphics API is drawing (`webgpu` or `webgl2`) and why it fell back, if it did.
- `ShopPlorm.startShift('career' | 'quick')`, `ShopPlorm.endShift()`, `ShopPlorm.enterTitle()`.
- `ShopPlorm.useAt('lane1')`: teleport to a station and use it (`timeclock`, `rack1`, `dock`, `parts`, `itshelf`, `desk`, `F-01`, `slot:milk`…).

## Credits

Game code, art (procedural low-poly models) and sound (procedural WebAudio) are original to this project. 3D rendering by [three.js](https://threejs.org) (MIT). Fonts: Archivo and IBM Plex Mono via Google Fonts.
