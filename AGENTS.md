# Sleep On It: instructions for agents

- Read `docs/architecture.md` first. Every code file belongs to a layer in
  `.structure.json`; follow the `structure` skill.
- Issues are tracked with `bd` (embedded Dolt, stealth mode) in this repo.
- Before calling work done: `npm run check`, `npm run typecheck`, `npm test`,
  and `structure check`.
- `npm run app` builds and opens the app. `docs/mac-run.md` is the checklist for the Mac.
- `npm run fetch:temporal` must have been run once; tests start a real local
  Temporal server from `vendor/`.
- Tests never reach ChatGPT. Use the fake model or `test/fixtures/fake-opencode.ts`.
- The Mac build and real overnight runs happen on Bob's Mac, which the DGX
  cannot reach.
