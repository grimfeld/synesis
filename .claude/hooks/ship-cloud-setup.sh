#!/usr/bin/env bash
# Installs the project's build toolchains at the start of a Claude Code cloud session.
# Written by /swe-factory:setup-ship, run by the SessionStart hook in .claude/settings.json.
#
#   bash ship-cloud-setup.sh [shipping.md]   (default: $CLAUDE_PROJECT_DIR/docs/agents/shipping.md)
#
# Outside a cloud session (CLAUDE_CODE_REMOTE is not "true") it does nothing. In one, it reads
# the "## Build environment" section of shipping.md, pulls its Image (`docker pull`) if there is
# one, then runs each Setup command, with ~/.cargo/bin on the PATH once a command has made it
# (so a cargo command can follow a rustup install). It always exits 0, so the session starts
# even when a command fails: it prints the failing ones, and the builder's own Check decides.
#
# It needs nothing from the swe-factory plugin, and reads the section as the plugin's parser does
# (parseBuildEnvironment in skills/build-spec/scripts/environment-check.mjs): only lines after the
# first "## Build environment" heading (any case) and before the next "## " heading count. A
# line is an optional "-" or "*" bullet, then the label (any case) with optional ** around it
# or its colon, then its value. The Setup commands are the backticked spans of the last Setup
# line that has any (blank spans dropped), the Image the first span of the last such Image
# line; "none" (no backticks) leaves a line empty. An Image that isn't an image name
# (^[A-Za-z0-9][A-Za-z0-9._/:@-]*$) is skipped with a line saying so.

[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0

shipping="${1:-${CLAUDE_PROJECT_DIR:-.}/docs/agents/shipping.md}"
[ -f "$shipping" ] || exit 0

# Prints the commands of one Build environment line ("image" or "setup", lowercase), one per line.
spans() {
  awk -v name="$1" '
    { low = tolower($0); heading = low; gsub(/^[ \t]+|[ \t]+$/, "", heading) }
    heading == "## build environment" && !seen { inside = 1; seen = 1; next }
    /^##[ \t]/ { inside = 0; next }
    inside && match(low, "^[ \t]*([-*][ \t]*)?([*][*])?" name "([*][*])?:([*][*])?") {
      line = substr($0, RLENGTH + 1); found = ""
      while (match(line, /`[^`]+`/)) {
        span = substr(line, RSTART + 1, RLENGTH - 2)
        gsub(/^[ \t]+|[ \t]+$/, "", span)
        if (span != "") found = found span "\n"
        line = substr(line, RSTART + RLENGTH)
      }
      if (found != "") last = found
    }
    END { printf "%s", last }
  ' "$shipping"
}

commands=()
image="$(spans image | head -n 1)"
# An Image is a name to pull, never shell: anything else is skipped.
image_name='^[A-Za-z0-9][A-Za-z0-9._/:@-]*$'
if [[ -n "$image" && ! "$image" =~ $image_name ]]; then
  echo "ship cloud setup: skipped the Image \`$image\`: not an image name."
elif [ -n "$image" ]; then
  commands+=("docker pull $image")
fi
while IFS= read -r command; do
  commands+=("$command")
done < <(spans setup)

[ "${#commands[@]}" -gt 0 ] || exit 0

failed=0
for command in "${commands[@]}"; do
  # The commands' own output goes to stderr, out of the session's context.
  bash -c "$command" </dev/null >&2
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "ship cloud setup: failed (exit $status): \`$command\`"
    failed=$((failed + 1))
  fi
  # rustup installs cargo into ~/.cargo/bin without touching this shell: let later commands find it.
  cargo_bin="${HOME:-}/.cargo/bin"
  if [ -n "${HOME:-}" ] && [ -d "$cargo_bin" ] && [[ ":$PATH:" != *":$cargo_bin:"* ]]; then
    export PATH="$cargo_bin:$PATH"
  fi
done
echo "ship cloud setup: ran ${#commands[@]} command(s) from the Build environment section of $shipping, $failed failed."
exit 0
