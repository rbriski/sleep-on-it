# Build requests

Mac builds run on Bob's Mac, by the build agent there. The DGX never contacts
the Mac: the agent reads this folder over `ssh dgx` and writes its result back.

| Folder | Holds |
| --- | --- |
| `open/` | Requests waiting to be built. |
| `done/` | Requests that built and passed their checks, with the agent's report appended. |
| `failed/` | Requests that did not, with the failing command and its output. |
| `out/` | The built `.dmg` files. Not committed. |

To ask for a build, copy `TEMPLATE.md` to `open/<YYYY-MM-DD>-<slug>.md`, fill it
in and commit it. On the Mac, `herdr agent prompt builder "build sleep-on-it"`
starts it right away.

The agent may fix packaging only (the packaging script, its config,
entitlements, the icon), on a branch named `build/<slug>` that it pushes here
for review. It never changes app code or `main`.
