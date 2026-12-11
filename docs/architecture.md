# Architecture

How Sleep On It is put together and where new code goes.

## What the app is

An Electron desktop app that researches one question overnight. Electron's main
process starts three child processes and stops them on quit:

- the Temporal development server (a pinned `temporal` binary in `vendor/`),
  with its state saved to a file in the app's data folder;
- OpenCode (the pinned `opencode-ai` package), which holds the ChatGPT sign-in
  and talks to the model. It is shut in its own folder under the app's data and
  may do nothing but answer, search the web and read web pages;
- the worker, a plain Node process that runs the research workflow and its
  activities. Each research step is one short conversation with OpenCode over
  local HTTP, removed when the step ends.

The app's own SQLite database is the record of every run: steps, notes, parked
questions, reports and the receipt. Temporal's file only holds runs in flight
and can be discarded between app versions. Temporal documents its development
server as not meant for production, so nothing the owner needs to keep lives
only there.

Only short summaries and IDs pass through Temporal; full notes stay in the app
database. The ChatGPT sign-in is kept by OpenCode in its own folder, and the
app never holds a password or a key.

## Layers

<!-- structure:layers:begin -->
| Layer | Files | Owns | Must not |
| --- | --- | --- | --- |
| shell | `src/shell/locations.ts`, `src/shell/main.ts`, `src/shell/preload.ts` | The Electron window, preload and IPC registration. Wiring only. | Decide anything. No other layer imports Electron. |
| host | `src/host/activity.ts`, `src/host/host.ts`, `src/host/protocol.ts`, `src/host/schedule.ts` | Commands from the screens, the state sent back to them, and starting the engine with OpenCode as a service. | Import Electron or hold research logic. |
| engine | `src/engine/engine.ts`, `src/engine/lease.ts`, `src/engine/ports.ts`, `src/engine/process.ts` | Starting, supervising and stopping the Temporal server, the worker and any extra service processes; ports; the data folder. Meant to be extracted for later apps. | Know anything about research, the model or the screens. |
| research | `src/research/activities.ts`, `src/research/prompts.ts`, `src/research/types.ts`, `src/research/worker.ts`, `src/research/workflows.ts` | The research workflow, its activities, prompts and budget rules, and the worker that runs them. | Talk to the model except through providers, or put notes into Temporal history. |
| providers | `src/providers/model.ts`, `src/providers/opencode.ts` | The model: OpenCode on a ChatGPT subscription. Starting it shut in its own folder, sign-in, and one request per research step. | Store anything or decide what to research. |
| store | `src/store/store.ts` | The app database: runs, steps, notes, parked questions, reports. | Decide behaviour. |
| ui | `src/ui/app.ts`, `src/ui/format.ts`, `src/ui/graph.ts`, `src/ui/markdown.ts` | The screens: rendering state and sending commands. | Decide what is allowed or call anything but the preload bridge. |
| Tooling | `src/providers/codex.ts`, `src/research/clerks.ts`, `src/research/policy.ts` | Code that only scripts use. Outside the app's layers. | Be imported by the app |
<!-- structure:layers:end -->

Only `src/shell/` imports Electron. Everything else takes what it needs as
arguments, so it runs under `node --test` with fakes.

## Rules of thumb

1. No decisions in the shell. An `if` about product behaviour belongs in the host.
2. A research step is saved under its step ID before it returns. A retried step
   returns the saved result, so nothing is paid for twice.
3. The worker runs on real Node, never inside Electron: Temporal supports
   nothing else.
4. Every code file belongs to a layer in `.structure.json`. Run
   `structure check` before calling work done.
