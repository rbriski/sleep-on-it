# Build requests

Mac and Windows builds run on Bob's Mac, by the build agent there. The DGX never contacts
the Mac: the agent reads this folder over `ssh dgx` and writes its result back.

| Folder | Holds |
| --- | --- |
| `open/` | Requests waiting to be built. |
| `done/` | Requests that built and passed their checks, with the agent's report appended. |
| `failed/` | Requests that did not, with the failing command and its output. |
| `out/` | The built `.dmg` and `-Setup.exe` files. Not committed. |

To ask for a build, copy `TEMPLATE.md` to `open/<YYYY-MM-DD>-<slug>.md`, fill it
in and commit it. That is all: a job on the Mac checks `open/` every minute,
also when a request is edited, and prompts the build agent when it is idle.
Do not edit a request after filing it: file a new one that says it supersedes
the old. The full rule is in the `mac-build` skill.

## Mac, Windows or both

One line in the request's front matter says which:

| Front matter | Result in `out/` |
| --- | --- |
| `platform: mac`, or no line | `<app>-<version>-arm64.dmg`, signed and notarized |
| `platform: windows` | `<app>-<version>-Setup.exe`, a signed per-user installer |
| `platform: both` | both, from the same version commit |

A Windows build is also made on the Mac. The agent runs the tests and
`npm run package:win`, which leaves an unsigned x64 folder with the launcher at
its root. Its helper then signs the launcher, builds and signs the installer,
and tests it on a Windows machine in Azure. The request gives it three lines:

    Windows folder: release/win-unpacked
    Windows launcher: Sleep On It.exe
    Windows icon: build/icon.ico

The launcher's name must not change between versions: it names the install
folder, the shortcuts and the entry in Windows Settings.

The Windows test is paid for by the minute and proves only that the installer
installs, upgrades and uninstalls and that the app's main process stays up for
30 seconds. It does not show a window, sign in or run a question. A request
says what Bob must check by hand. Do not file a Windows request just to try
something.

Each request covers one app. Sleep On It uses the root package and lockfile.
Bid Deck uses only the version in `apps/bid-desk/package.json` and has no
separate lockfile. Use `npm run deck:mac -- --release` and `npm run deck:win`
for Bid Deck. Its output is under `release/bid-deck/` and its Windows launcher
is `Bid Deck.exe`. Scope release tags to `bid-deck-v<version>` for this app
so the Sleep On It release sequence remains independent.

## Versions

The build agent sets the version, not the request. Every build adds 1 to the
patch number (`0.1.0`, `0.1.1`, `0.1.2`…) unless the request's front matter
says otherwise:

| Front matter | Result |
| --- | --- |
| none | patch + 1 |
| `bump: minor` | `0.1.7` becomes `0.2.0` |
| `bump: major` | `0.2.3` becomes `1.0.0` |
| `version: X.Y.Z` | that number; refused unless higher than the last build |

The agent makes the change on a branch `build/<slug>`, in one commit that
touches only the version in `package.json` and the lockfile, and builds from
it. Each file is named with the version and an older one is never
overwritten. Versions count across both platforms. A failed build does not use up a version.

When a report says a `build/<slug>` version branch was pushed, the requesting
agent merges it into `main`, so `main`'s version matches the build.

## Release and notify

Two more optional lines in the front matter:

| Front matter | Result |
| --- | --- |
| `release: github` | The build agent publishes the verified `.dmg` and `-Setup.exe` as a GitHub Release tagged `v<version>`. |
| `notify: <agent name>` | The build agent prompts that herdr agent on the DGX with the result when the build is done, passed or failed. |

Use `release: github` only when Bob wants the build public: the release is
public if the repo on GitHub is. The tag `v<version>` must point at a commit
that is already on GitHub, so push the requested commit before filing. Leave
the line out for a build that stays on the DGX.

Put `notify:` in every request, with your own agent's name from
`herdr agent list`.

## The watcher on the Mac

`watch/watch.sh` is that job and `watch/com.builder.watch.plist` runs it from
launchd. The copies here are older than the one installed on the Mac at
`~/dev/builds/watch.sh`, which is the one that runs. It is installed once, on the Mac, by the build agent:

1. Copy `watch.sh` to `~/dev/builds/watch.sh`.
2. Copy the plist to `~/Library/LaunchAgents/`, replacing `HOME_DIR` with the
   home folder.
3. `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.builder.watch.plist`
4. Read `~/Library/Logs/builder-watch.log` after the first run.

To watch another repo, add its name to `BUILD_REPOS` in the plist (separated by
spaces) and reload the job. The watcher only reads from the DGX; it remembers
what it has seen in `~/Library/Application Support/builder-watch/`.

Apart from the version, the agent may fix packaging only (the packaging
script, its config, entitlements, the icon), on a branch named `build/<slug>`
that it pushes here for review. It never changes app code or `main`.
