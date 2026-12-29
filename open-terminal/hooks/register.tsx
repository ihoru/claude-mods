import type { EngineInterface, Register } from 'claude-code'

// $1 is the folder to open. Prints "<terminal> <folder>" on success; exits 2 when the
// folder is missing, 3 when no graphical session is found, 4 when no terminal is found.
const OPEN = `
dir="$1"
[ -d "$dir" ] || { echo "No such folder: $dir"; exit 2; }

# The worktree (or repository) root that holds the folder, else the folder itself.
top=$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null) && [ -d "$top" ] && [ "$2" = root ] && dir="$top"

if [ "$(uname -s)" = Darwin ]; then
  open -a Terminal "$dir" && { echo "Terminal $dir"; exit 0; }
  exit 4
fi

# A session started outside the desktop (ssh, a service) has no display variables:
# take them from the sockets of the person's graphical session.
uid=$(id -u)
: "\${XDG_RUNTIME_DIR:=/run/user/$uid}"
export XDG_RUNTIME_DIR
if [ -z "$DBUS_SESSION_BUS_ADDRESS" ] && [ -S "$XDG_RUNTIME_DIR/bus" ]; then
  export DBUS_SESSION_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/bus"
fi
if [ -z "$WAYLAND_DISPLAY" ]; then
  for s in "$XDG_RUNTIME_DIR"/wayland-[0-9]*; do
    [ -S "$s" ] && { export WAYLAND_DISPLAY="\${s##*/}"; break; }
  done
fi
if [ -z "$DISPLAY" ]; then
  for s in /tmp/.X11-unix/X[0-9]*; do
    [ -S "$s" ] && { export DISPLAY=":\${s##*/X}"; break; }
  done
fi
[ -n "$DISPLAY$WAYLAND_DISPLAY" ] || { echo "No graphical session found (DISPLAY and WAYLAND_DISPLAY are unset)."; exit 3; }
if [ -z "$XAUTHORITY" ] && [ -n "$DISPLAY" ]; then
  for f in "$HOME/.Xauthority" "$XDG_RUNTIME_DIR"/gdm/Xauthority "$XDG_RUNTIME_DIR"/.mutter-Xwaylandauth.* "$XDG_RUNTIME_DIR"/xauth_*; do
    [ -f "$f" ] && { export XAUTHORITY="$f"; break; }
  done
fi

term=
for c in $TERMINAL x-terminal-emulator gnome-terminal ptyxis kgx konsole kitty alacritty wezterm foot xfce4-terminal tilix terminator mate-terminal lxterminal qterminal xterm; do
  command -v "$c" >/dev/null 2>&1 && { term="$c"; break; }
done
[ -n "$term" ] || { echo "No terminal emulator found. Set TERMINAL to yours."; exit 4; }

# x-terminal-emulator is a link: its target says which flags it takes.
kind=$(basename "$(readlink -f "$(command -v "$term")")")
kind="\${kind%.wrapper}"
[ "$kind" = gnome-terminal ] && [ "$term" = x-terminal-emulator ] && term=gnome-terminal

cd "$dir" || exit 2
start() { setsid nohup "$@" >/dev/null 2>&1 </dev/null & }
case "$kind" in
  # These hand the window to a running server, so the folder must be passed.
  gnome-terminal|kgx|xfce4-terminal|tilix|terminator|mate-terminal|lxterminal|alacritty|foot)
    start "$term" --working-directory="$dir" ;;
  ptyxis) start "$term" --new-window -d "$dir" ;;
  konsole|qterminal) start "$term" --workdir "$dir" ;;
  kitty) start "$term" --directory "$dir" ;;
  wezterm) start "$term" start --cwd "$dir" ;;
  # Any other starts its shell in the folder it was started from.
  *) start "$term" ;;
esac
echo "$term $dir"`

// $1 is the session's folder. Prints its root, "own" when the branch there has work of its
// own (uncommitted changes, or commits the default branch lacks) or "idle", then the
// repository's worktrees.
const WORKTREES = `
cd "$1" && git rev-parse --show-toplevel 2>/dev/null || exit 1
state=idle
[ -n "$(git status --porcelain 2>/dev/null | head -n 1)" ] && state=own
for base in origin/HEAD origin/main origin/master main master; do
  git rev-parse -q --verify "$base^{commit}" >/dev/null 2>&1 || continue
  [ -n "$(git rev-list -n 1 "$base..HEAD")" ] && state=own
  break
done
echo "$state"
git worktree list --porcelain`

const WRITERS = ['Edit', 'Write', 'NotebookEdit']

function resolvePath(path: string, base: string, home: string): string {
  const full = path === '~' || path.startsWith('~/') ? home + path.slice(1) : path
  const parts: string[] = []
  for (const part of (full.startsWith('/') ? full : `${base}/${full}`).split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }

  return `/${parts.join('/')}`
}

// The folders a shell command moved to (`cd <folder>`, `git -C <folder>`), in order.
// Variables the command itself sets are filled in; a folder that needs any other is skipped.
export function foldersOf(command: string, cwd: string, home: string): string[] {
  const vars: Record<string, string> = { HOME: home, PWD: cwd }
  const found: string[] = []
  let base = cwd
  const word = `("[^"]*"|'[^']*'|[^\\s;&|()<>"']+)`
  const steps = new RegExp(
    `(?:^|[\\s;&|(])(?:(\\w+)=${word}|(cd|git\\s+-C)\\s+(?:--\\s+)?${word})`,
    'g',
  )

  for (const [, name, value, verb, target] of command.matchAll(steps)) {
    const raw = value ?? target ?? ''
    let text = raw.replace(/^["']|["']$/g, '')
    if (!raw.startsWith("'")) {
      text = text.replace(/\$(?:(\w+)|\{(\w+)\})/g, (all, a, b) => vars[a ?? b] ?? all)
    }
    if (name) {
      vars[name] = text.startsWith('~/') ? home + text.slice(1) : text
      continue
    }
    if (!text || text === '-' || /[$`]/.test(text)) continue
    const folder = resolvePath(text, base, home)
    found.push(folder)
    if (verb === 'cd') base = folder
  }

  return found
}

// The worktree Claude last worked in, when it is another one of the session's repository.
// A session may start in a worktree made for it and do its task in a second one, so the
// session's own transcript is read: the files Claude wrote and the folders its commands
// moved to. Undefined keeps the session's own worktree.
async function taskWorktree($: EngineInterface, cwd: string): Promise<string | undefined> {
  const { exitCode, stdout } = await $.process.run(['sh', '-c', WORKTREES, 'sh', cwd])
  if (exitCode !== 0) return undefined
  const [root, state, ...list] = stdout.split('\n')
  if (state !== 'idle') return undefined

  const trees = list
    .join('\n')
    .split('\n\n')
    .filter(entry => entry.startsWith('worktree ') && !/^(prunable|bare)/m.test(entry))
    .map(entry => entry.split('\n')[0]?.slice('worktree '.length) ?? '')
  // The first entry is the main checkout, where a session goes to fetch or add a worktree.
  const main = list[0]?.slice('worktree '.length)
  const treeOf = (path: string) =>
    trees
      .filter(tree => path === tree || path.startsWith(`${tree}/`))
      .sort((a, b) => b.length - a.length)[0]

  const home = (await $.env.get('HOME')) ?? ''
  const uses = (await $.session.messages()).flatMap(message => message.toolUses)
  for (const { tool, input } of uses.reverse()) {
    if (WRITERS.includes(tool)) {
      const tree = treeOf(String(input.file_path ?? input.notebook_path ?? ''))
      if (tree === root) return undefined
      if (tree && tree !== main) return tree
    } else if (tool === 'Bash') {
      const tree = foldersOf(String(input.command ?? ''), cwd, home)
        .map(treeOf)
        .filter(found => found && found !== main && found !== root)
        .at(-1)
      if (tree) return tree
    }
  }

  return undefined
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'terminal',
      description: "Open a terminal window on the desktop in the task's worktree",
      argumentHint: '[path]',
    })

    return next(e)
  })

  on('command.run', { command: 'terminal' }, async ($, e) => {
    const cwd = await $.session.cwd()
    let dir = e.args.trim()
    // With no path the worktree root is opened; a given path is opened as it is.
    const mode = dir ? 'exact' : 'root'
    if (dir.startsWith('~/')) dir = `${(await $.env.get('HOME')) ?? ''}${dir.slice(1)}`
    if (!dir) dir = (await taskWorktree($, cwd).catch(() => undefined)) ?? cwd
    else if (!dir.startsWith('/')) dir = `${cwd}/${dir}`

    try {
      const { exitCode, stdout } = await $.process.run(['sh', '-c', OPEN, 'sh', dir, mode])
      const out = stdout.trim()
      if (exitCode !== 0) return { text: out || `Could not open a terminal in ${dir}.` }
      const [term, ...where] = out.split(' ')

      return { text: `Opened ${term} in ${where.join(' ')}.` }
    } catch (error) {
      return { text: `Could not open a terminal in ${dir}: ${String(error)}` }
    }
  })
}
