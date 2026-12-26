# Plot Study: Bangkok zone Y.9-10

Draw a plot, pick a building type, and see what the rules allow and which designs fit, in 3D on the real site.

    npm install
    npm run dev      # local
    npm test         # engine tests
    npm run build    # static site in dist/

- `src/engine/rules.ts` every number, with its clause
- `src/engine/envelope.ts` allowed space from the plot outline
- `src/engine/designs.ts` design generator
- `src/engine/check.ts` separate checker that measures the finished drawing
- `src/scene.ts` three.js scene, `src/App.tsx` interface, `src/worker.ts` solver thread
- `docs/rules.md` rule table and reading notes
- `scripts/` how `public/data/site.json` was made

Data: © OpenStreetMap contributors and Overture Maps (ODbL), Microsoft and Google building footprints, Google Open Buildings 2.5D Temporal (CC BY 4.0). Zone boundary from the BMA comprehensive plan map (MR 2556).

A concept study, not a permit check.
