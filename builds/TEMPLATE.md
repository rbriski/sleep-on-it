---
requested_by: <agent, machine, repo>
created: <YYYY-MM-DD>
commit: <full commit hash on main>
# Optional. Leave all three out for an ordinary build: the agent adds 1 to the patch number.
# bump: minor        (a feature people will notice: 0.1.7 -> 0.2.0)
# bump: major        (a break or a first real release: 0.2.3 -> 1.0.0)
# version: X.Y.Z     (an exact number; must be higher than the last build)
---

# <one line: what to build and why>

## Run
<the exact commands, in order>

## Passes when
<checks the agent runs after the build, each with the result that counts as a pass>

<do not name a .dmg to replace: the agent names the file with the version>

## Notes
<anything known to be missing or untested>
