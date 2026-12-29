#!/bin/sh
# gmstack SessionStart hook: prints routing guidance, which Claude Code adds to the
# session context. On by default.
#
# Turn it off (first match wins):
#   - env:     GMSTACK_ROUTING=off
#   - project: a file .gmstack/routing containing "off" at the repo root
#   - user:    a file ~/.config/gmstack/routing containing "off"
# Any other value, or no setting, leaves routing on.
#
# Routing is also skipped outside a git repo or project: no git work tree, and no
# package.json or CHECKLIST.md at the working directory.
#
# Always exits 0 so a problem here never blocks a session.

is_off() { [ -f "$1" ] && [ "$(tr -d ' \t\r\n' <"$1" | tr 'A-Z' 'a-z')" = "off" ]; }

[ "$(printf '%s' "${GMSTACK_ROUTING:-}" | tr 'A-Z' 'a-z')" = "off" ] && exit 0

tasks=
root=${CLAUDE_PROJECT_DIR:-$(pwd)}
if top=$(git -C "$root" rev-parse --show-toplevel 2>/dev/null); then
  root=$top
  tasks=$(git -C "$root" rev-parse --absolute-git-dir 2>/dev/null)/gmstack/tasks
elif [ ! -f "$root/package.json" ] && [ ! -f "$root/CHECKLIST.md" ]; then
  exit 0
fi

is_off "$root/.gmstack/routing" && exit 0
is_off "${XDG_CONFIG_HOME:-$HOME/.config}/gmstack/routing" && exit 0

cat "$(dirname "$0")/routing.md" 2>/dev/null || exit 0

if [ -f "$root/CHECKLIST.md" ]; then
  printf '\nThis repository is managed by gmstack: CHECKLIST.md at the repo root tracks checklist items and their evidence. Keep it current through the gmstack checklist skill when work changes an item.\n'
fi

# Avoid starting Node on the ordinary path with no custom workflows.
pb=
for dir in "${XDG_CONFIG_HOME:-$HOME/.config}/gmstack/playbooks" "$root/.gmstack/playbooks" "$root/.gm/playbooks"; do
  [ -d "$dir" ] || continue
  pb=$(node "$(dirname "$0")/playbooks.mjs" "$root" 2>/dev/null) ||
    pb="Inspect project playbooks with check-playbooks.mjs before selection."
  break
done
if [ -n "$pb" ]; then
  printf '\nProject playbooks (gm checks and applies them):\n%s\n' "$pb"
fi

for note in "$root"/.gmstack/trail/*.md "$root"/.gm/trail/*.md; do
  if [ -f "$note" ]; then
    printf '\nFor a requested handoff, check .gmstack/trail/ and legacy .gm/trail/ against the current task and worktree before resuming.\n'
    break
  fi
done

if [ -n "$tasks" ] && { [ -d "$root/.gmstack/tasks" ] || [ -d "$tasks" ]; }; then
  script=$(cd "$(dirname "$0")" && pwd)/../skills/gm/scripts/task.mjs
  if context=$(cd "$root" && node "$script" context 2>/dev/null); then
    if [ -n "$context" ]; then printf '\n%s\n' "$context"; fi
  else
    printf '\nExisting gmstack checkpoint unreadable. Check task.mjs before resuming.\n'
  fi
fi
exit 0
