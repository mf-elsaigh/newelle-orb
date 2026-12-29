# Newelle Orb

A GNOME Shell extension that adds a small floating button for the
[Newelle](https://github.com/qwersyk/Newelle) Mini Window.

Status: phase 1, for GNOME Shell 48. Works on X11; a full Wayland session is not
yet tested.

| Click when | Result |
|---|---|
| Newelle is not running | Starts it in its Mini Window |
| Newelle runs without a Mini Window | Opens the Mini Window and hides the full window |
| Mini Window is minimized or not focused | Restores and focuses it |
| Mini Window is focused | Minimizes it |

Drag the orb to move it. Ctrl+Alt+Tab reaches it from the keyboard; Enter or
Space activates it.

## Install

```bash
cd ~/PycharmProjects/newelle-orb
UUID=newelle-orb@mf-elsaigh.github.io
gnome-extensions pack extension --force -o /tmp \
  --extra-source=newelle.js --extra-source=orb.js --extra-source=miniTitles.js
gnome-extensions install --force /tmp/$UUID.shell-extension.zip
```

This installs to `~/.local/share/gnome-shell/extensions/newelle-orb@mf-elsaigh.github.io`
and compiles the settings schema. A running Shell does not see a new or changed
extension until it restarts.

Remove it with `gnome-extensions uninstall newelle-orb@mf-elsaigh.github.io`.

## Test

### 1. Nested Wayland session

This works from an X11 or Wayland login.

1. **Quit the normal Newelle** by closing its full window. `flatpak ps` must no
   longer list it. The nested session has its own bus, so it would otherwise
   start a second Newelle on the same chats and settings.
2. Install as above, then run:

   ```bash
   dbus-run-session -- sh -c '
     gnome-shell --nested --wayland &
     sleep 6
     gnome-extensions enable newelle-orb@mf-elsaigh.github.io
     wait' 2>&1 | tee /tmp/newelle-orb.log
   ```

3. Work through the checklist inside the nested window. Skip lock, logout and
   monitor changes there.
4. Quit Newelle inside the nested session before closing it.

The nested session shares your GNOME settings, so the extension stays enabled
for your next login. Undo with
`gnome-extensions disable newelle-orb@mf-elsaigh.github.io`.

### 2. Real Wayland session

Log out, choose the Wayland "GNOME" session from the gear menu, and log in.

```bash
echo $XDG_SESSION_TYPE      # wayland
gnome-extensions enable newelle-orb@mf-elsaigh.github.io
gnome-extensions info newelle-orb@mf-elsaigh.github.io      # State: ACTIVE
journalctl --user -f -o cat /usr/bin/gnome-shell          # keep open while testing
```

### 3. X11 session

Log in with "GNOME on Xorg" and repeat. After reinstalling, restart the Shell
with Alt+F2, `r`, Enter.

### Checklist

**Extension**
- [ ] Turns off and on five times with no errors in the journal
- [ ] Turning it off removes the orb and stops keeping the Mini Window on top
- [ ] Preferences open, and every row takes effect immediately
- [ ] "Newelle settings" is enabled only while Newelle runs, and opens a usable window

**Orb**
- [ ] Stays above normal, maximized and fullscreen windows
- [ ] "Hide in fullscreen" and "Hide in overview" work, together and separately
- [ ] Windows and desktop next to it take clicks normally
- [ ] Small movement still counts as a click; a drag never opens the window
- [ ] Cannot be dragged under the panel or off the screen
- [ ] Works by touch, if available
- [ ] Ctrl+Alt+Tab reaches it, and Enter or Space activates it
- [ ] Position survives logout, scale change and monitor unplug
- [ ] No conflict with Dash to Panel or the tray extensions

**Mini Window**
- [ ] Opens when Newelle is stopped, in the background, and with its full window open
- [ ] Gets keyboard focus, so typing works immediately
- [ ] Stays above after clicking another app
- [ ] Still above after closing it with Escape and reopening, three times
- [ ] Orb click while typing **minimizes** it, and does not close it or open the full window
- [ ] Minimize then restore, three times: still above, on all workspaces, and the chat panel, open chat and draft text are intact
- [ ] Minimizing during a response does not interrupt it
- [ ] Orb click while it is visible but not focused only focuses it
- [ ] Chat panel returns intact to the full window after closing with Escape
- [ ] Settings, Voice Mode and Downloads windows are not forced on top
- [ ] Works with Newelle in Arabic and in English

**Lifecycle**
- [ ] Clicking right after launching Newelle normally does not break it
- [ ] Rapid clicks open one window
- [ ] Orb recovers after `flatpak kill io.github.qwersyk.Newelle`, and the next click starts Newelle
- [ ] Lock and unlock with the Mini Window open, then minimized: one orb, and the same window is still tracked

## Development

`extension/miniTitles.js` lists the translated Mini Window titles. After Newelle
updates its translations, regenerate it (needs `msgfmt`):

```bash
tools/gen_titles.py ../Newelle
```

Static checks:

```bash
for f in extension/*.js; do node --input-type=module --check < "$f"; done
python3 -m json.tool extension/metadata.json
glib-compile-schemas --strict --dry-run extension/schemas
```

## License

GPL-3.0-or-later
