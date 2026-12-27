# Groomer sim

Browser proof of concept: two mountains, one snowcat, one storm.

- `index.html`, `css/`, `js/`: the game. No build step. three.js 0.170.0 loads from jsDelivr.
- `js/snow.js`: the movable snow. `js/drive.js`: the cat and the morning ride. `js/levels.js`: mountains, jump design and scoring. These have no graphics code.
- `npm test`: checks that snow is conserved and that each contract can be finished in one night.

Run it locally with any static server, for example `npx serve`.
