# ShopPlorm Shift

A 3D browser game where you work a shift as a store employee at PlormMart. Ring up shoppers at the till, restock shelves, receive deliveries, raise purchase orders, repair freezers through maintenance work orders, close IT tickets, handle returns at the service desk, and get graded on a till-receipt performance review at closing time.

The systems you use: **POS**, **WMS** (stock), **Purchasing**, **CMMS** (maintenance), **ITSM** (IT service), **CRM** (service desk), **HR** and company **mail**, all on an in-game handheld called PlormOS.

The full design (systems, tuning numbers, progression, architecture) is in [GAME_DESIGN.md](GAME_DESIGN.md).

## Run it

No build step or dependencies. Serve this folder with any static web server (ES modules do not load from `file://`):

```sh
cd game
python3 -m http.server 8000
```

Then open <http://localhost:8000>. A browser with WebGL is required.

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
js/main.js        boot, shift lifecycle and frame loop
js/three.js       the single import point for three.js (the copy in vendor/)
js/three.cdn.js   the same release from jsDelivr: publish it as js/three.js for a copy hosted without vendor/
js/core/          game state, event bus, procedural audio, seeded RNG, helpers
js/data/          catalog (products, assets, IT items, staff, policy, levels) and store layout
js/systems/       pos, inventory, procurement, cmms, itsm, crm, hr, mail, shopper, director, guide, review
js/world/         three.js scene, store builder, models, navigation, player, customers, staff, floating tags
js/ui/            HUD, PlormOS apps, station screens, interactions, input, title and review screens
vendor/           three.js r186 (MIT licence, see THREE-LICENSE.txt)
```

## Testing hook

Open the page with `?debug` (for example `http://localhost:8000/?debug`) to expose `window.ShopPlorm` in the console:

- `ShopPlorm.G`: the live shift state (set `ShopPlorm.G.speed = 10` to fast-forward).
- `ShopPlorm.startShift('career' | 'quick')`, `ShopPlorm.endShift()`, `ShopPlorm.enterTitle()`.
- `ShopPlorm.useAt('lane1')`: teleport to a station and use it (`timeclock`, `rack1`, `dock`, `parts`, `itshelf`, `desk`, `F-01`, `slot:milk`…).

## Credits

Game code, art (procedural low-poly models) and sound (procedural WebAudio) are original to this project. 3D rendering by [three.js](https://threejs.org) (MIT). Fonts: Archivo and IBM Plex Mono via Google Fonts.
