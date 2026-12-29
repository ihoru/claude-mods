# claude-mods

Small mods for Claude Code and the Claude desktop app.

## open-in-pycharm

Adds a `/pycharm` slash command that opens the session's project (or a path you give it) in PyCharm. Works on Linux, macOS and Windows, with or without JetBrains Toolbox.

- `/pycharm` opens the session's folder, `/pycharm <folder>` opens that folder.
- `/pycharm <file>[:line[:column]]` opens the file in the session's project, at the line if given (relative paths resolve against the session folder).
- It finds PyCharm on PATH and in the usual install locations. If it cannot, Claude searches the machine for it, asks you for the launcher's path if that fails, and saves the path for next time.
- `/pycharm --reset` forgets a saved path.

### Install

At the prompt of a terminal session:

```
/plugin install open-in-pycharm --marketplace ihoru/claude-mods
```

From a shell:

```
claude plugin install open-in-pycharm --marketplace ihoru/claude-mods
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `ihoru/claude-mods`, then Add plugin.

## open-terminal

Adds a `/terminal` slash command that opens a terminal window on the desktop of the machine the session runs on, in the worktree of the task. Works on Linux (X11 and Wayland) and macOS.

- `/terminal` opens the git root of the session's folder (the worktree), or the session's folder itself outside git.
- When the branch there has no work of its own (no uncommitted changes, no commits the default branch lacks) and Claude has been working in another worktree of the same repository, `/terminal` opens that worktree. This is for sessions that start in an automatically created worktree and do the task in a second one. The worktree is found in the session's own transcript: the last one where Claude wrote a file or that its commands moved to with `cd` or `git -C`. `/terminal .` always opens the session's folder.
- `/terminal <folder>` opens that folder (relative paths resolve against the session folder).
- The terminal is taken from `$TERMINAL`, then `x-terminal-emulator`, then the usual ones: gnome-terminal, ptyxis, konsole, kitty, alacritty, wezterm, foot, xfce4-terminal, tilix, terminator, xterm. On macOS it opens Terminal.app.
- The window is started detached from the session. When the session has no `DISPLAY`, `WAYLAND_DISPLAY` or D-Bus session address (a session started over Remote Control or ssh), they are taken from the graphical session's sockets.

### Install

```
/plugin install open-terminal --marketplace ihoru/claude-mods
```

From a shell:

```
claude plugin install open-terminal --marketplace ihoru/claude-mods
```
