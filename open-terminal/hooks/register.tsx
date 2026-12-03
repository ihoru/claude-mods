import type { Register } from 'claude-code'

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

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'terminal',
      description: "Open a terminal window on the desktop in the session's worktree",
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
    if (!dir) dir = cwd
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
