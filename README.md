# Groomer sim

Browser proof of concept: two mountains, one snowcat, one storm.

- `index.html`, `css/`, `js/`: the game. No build step. three.js 0.170.0 loads from jsDelivr.
- `js/snow.js`: the movable snow. `js/drive.js`: the cat and the morning ride. `js/levels.js`: mountains, jump design and scoring. These have no graphics code.
- `js/detail.js`: the snow grain texture and glints. `js/scene.js`: the snow shader, with shadows cast by the snow itself. `js/fx.js`: flakes, spray, clods and the storm haze.
- `js/rider.js`: the skier and snowboarder, posed every frame from the ride. `js/layers.js`: layered materials (paint, metal, wood, glass, cloth) with grime, frost and settled snow, plus sky reflections.
- Blizzard mode: `weather`, `haze` and `rescue` in `js/main.js`; drifting is `storm` in `js/snow.js`.
- `npm test`: checks that snow is conserved and that each contract can be finished in one night. Run one part with `node test/sim.test.js run`, `jump` or `blizzard`.

Run it locally with any static server, for example `npx serve`.
