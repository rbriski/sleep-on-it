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
in and commit it. That is all: a job on the Mac checks `open/` every five
minutes and prompts the build agent when the list of waiting requests changes.

## The watcher on the Mac

`watch/watch.sh` is that job and `watch/com.builder.watch.plist` runs it from
launchd. It is installed once, on the Mac, by the build agent:

1. Copy `watch.sh` to `~/dev/builds/watch.sh`.
2. Copy the plist to `~/Library/LaunchAgents/`, replacing `HOME_DIR` with the
   home folder.
3. `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.builder.watch.plist`
4. Read `~/Library/Logs/builder-watch.log` after the first run.

To watch another repo, add its name to `BUILD_REPOS` in the plist (separated by
spaces) and reload the job. The watcher only reads from the DGX; it remembers
what it has seen in `~/Library/Application Support/builder-watch/`.

The agent may fix packaging only (the packaging script, its config,
entitlements, the icon), on a branch named `build/<slug>` that it pushes here
for review. It never changes app code or `main`.
