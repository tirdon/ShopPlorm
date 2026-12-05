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
| `bun run typecheck` | Type-checks the whole game (strict TypeScript). |

Browsers do not run the game from `file://`; use the dev server or serve a build.

### Graphics

The store is drawn with three.js `WebGPURenderer`. It uses **WebGPU** where the browser offers it and can draw with it, and falls back to **WebGL 2** otherwise. The game checks this at start-up, because some drivers offer WebGPU but cannot present it. For testing, `?webgpu` skips the check and `?webgl2` forces WebGL 2.

### GPU compute

The market (65,536 trading agents, or 4,096 on a software GPU such as SwiftShader), price-cap and risk Monte Carlo (16,384 paths) and demand forecast (8,192 scenarios) run as WGSL compute shaders when WebGPU is available, even if the 3D view fell back to WebGL 2. Without WebGPU, the same algorithms run in TypeScript with fewer agents and paths. **PlormOS → Markets → Compute** shows which engine is running. To compare the GPU with the CPU on your machine, open <http://localhost:3000/gpu-check> while the dev server runs.

## How to play

- **Start Day 1: onboarding** walks you through the shop floor, one step at a time. **Day 2** does the same for the back office with Omar from Finance. **Quick shift** drops you into a busy day without touching your career.
- Your shift runs 08:50 to 17:00. One real second is one store minute; time slows to a quarter while a screen is open.
- Floating tags over the store show what needs you, with an icon and words (*F-01 · compressor relay failure*). Red is urgent, yellow needs you, blue is a to-do. When the spot is off screen, the tag pins to the screen edge and its arrow points the way. Click a tag (or use **Show me** on the guide card) to walk there.
- Badges over shoppers say what they need: a clock while they wait (its ring empties as their patience runs out), a speech bubble at the service desk, a crossed-out box when an item was not on the shelf. A shopper who puts the basket down and folds their arms is fed up. Walk up to a coworker to see their name and job.
- Messages pop up bottom left, newest at the bottom. PlormOS groups its apps by place: **Floor**, **Office** and **You**.
- Screens tell you what a button will do before you press it: Purchasing says who approves an order and when it arrives, the AP inbox says what a decision posts, and a button that is off says why.
- Ledger and Finance only post from the **back-office PC** in the office, and only while the office network is up.
- After 17:00: cash up Lane 1 (a blind count of the drawer), lock the deposit bag in the office safe, close the day at the PC, then clock out for your review. Better reviews earn XP, promotions, higher wages, a bigger approval limit and perks.
- Your net pay goes into a wallet that starts with $300. Trade PlormEx stocks and join the ESPP in **PlormOS → Markets → My wallet**, or at the ticker board in the break room. Do not trade on confidential mail from Dana: that is insider dealing.

| Action | Keyboard and mouse | Touch |
|---|---|---|
| Walk | WASD / arrow keys, or click the floor | Joystick, or tap the floor |
| Use the thing in front of you | E or Space, or click it | Use button |
| PlormOS handheld | Tab | PlormOS button |
| Camera | Q / R, right-drag, mouse wheel | Drag, pinch |
| Pause / fast-forward | P / F | Clock buttons |
| Move between choices (quotes, AP decisions) | Arrow keys | Tap |
| Close a screen, pause menu | Esc | ✕ |

Progress (day, XP, level, certificates, wallet, holdings and the market) is saved in your browser's local storage. **Reset career** is on the title screen.

## Project layout

```
index.html        page shell and loading screen
gpu-check.html    GPU against CPU comparison of the compute kernels (/gpu-check on the dev server)
css/game.css      interface styles
scripts/          Bun scripts: dev server, build, static preview server
src/main.ts       boot, shift lifecycle and frame loop
src/core/         game state, event bus, procedural audio, seeded RNG, helpers
src/data/         catalog (products, assets, IT items, staff, policy, levels), store layout, and looks (what people wear)
src/systems/      pos, inventory, procurement, cmms, itsm, crm, hr, mail, shopper, director, guide, review
src/fin/          ledger and chart of accounts, AP and three-way match, bank, purchase quotes, forecast, treasury, close
src/markets/      commodity and stock instruments, the agent market, news, wallet and compliance
src/gpu/          WebGPU device, WGSL kernels, GPU and CPU engines, shared PCG random numbers
src/world/        three.js scene and renderer, store builder (safe, ticker board), models, people (builder, poses, badges, labels), navigation, player, customers, staff, tags
src/ui/           HUD, PlormOS, station screens, cash-up counter, charts, interactions, input, title and review screens
src/ui/apps/      Ledger, Finance and Markets apps
tests/            bun test suites
```

Everything is TypeScript with `strict` on. The shared state (`G`, `R`, `CAREER`) is typed in `src/core/state.ts`, and each system exports the types of the part of the state it owns.

## Testing hook

Open the page with `?debug` (for example `http://localhost:3000/?debug`) to expose `window.ShopPlorm` in the console:

- `ShopPlorm.G`: the live shift state (set `ShopPlorm.G.speed = 10` to fast-forward).
- `ShopPlorm.gpu`: which graphics API is drawing (`webgpu` or `webgl2`), the GPU's vendor and whether it is a software GPU, and why it fell back, if it did.
- `ShopPlorm.compute`: which compute engine runs the simulations, with its sizes and last timings.
- `ShopPlorm.wallet()`: your wallet, holdings and trades.
- `ShopPlorm.startShift('career' | 'quick')`, `ShopPlorm.endShift()`, `ShopPlorm.enterTitle()`.
- `ShopPlorm.useAt('lane1')`: teleport to a station and use it (`timeclock`, `rack1`, `dock`, `parts`, `itshelf`, `desk`, `F-01`, `slot:milk`…).

## Credits

Game code, art (procedural low-poly models) and sound (procedural WebAudio) are original to this project. 3D rendering by [three.js](https://threejs.org) (MIT). Fonts: Archivo and IBM Plex Mono via Google Fonts.
