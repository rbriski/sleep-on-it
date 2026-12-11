#!/bin/sh
# Runs on the Mac every few minutes, from launchd. Looks at each repo's builds/open/ on
# the DGX and prompts the build agent when the list of waiting requests has changed.
# Mac → DGX only. See builds/README.md.
#
#   BUILD_REPOS   repos under ~/dev on the DGX to watch (default: sleep-on-it)
#   BUILDER       herdr agent to prompt (default: builder)
set -u
PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
state="${BUILDER_STATE:-$HOME/Library/Application Support/builder-watch}"
mkdir -p "$state"

for repo in ${BUILD_REPOS:-sleep-on-it}; do
  # If the DGX cannot be reached, leave the record alone and try again next time.
  listing=$(ssh -o BatchMode=yes -o ConnectTimeout=10 dgx "ls ~/dev/$repo/builds/open/") || continue
  waiting=$(printf '%s\n' "$listing" | grep '\.md$' | sort)
  seen=$(cat "$state/$repo" 2>/dev/null)
  [ "$waiting" = "$seen" ] && continue
  # A changed list with requests in it means a new request, or one finished and more wait.
  if [ -n "$waiting" ]; then
    herdr agent prompt "${BUILDER:-builder}" "build $repo" || continue
    echo "$(date '+%Y-%m-%d %H:%M') prompted for $repo: $(echo $waiting)"
  fi
  printf '%s\n' "$waiting" > "$state/$repo"
done
