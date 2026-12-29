// SPDX-License-Identifier: GPL-3.0-or-later
// Starts Newelle and tracks its Mini Window.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {MINI_TITLES} from './miniTitles.js';

const APP_ID = 'io.github.qwersyk.Newelle';
const OBJECT_PATH = '/io/github/qwersyk/Newelle';
const WINDOW_IDS = [APP_ID, 'newelle'];

const START_TIMEOUT_S = 30;
const TOGGLE_TIMEOUT_S = 3;
// Newelle owns its bus name before its UI exists, and toggle_mini_window does
// not check for that. `--mini` does, so it is used right after startup.
const STARTUP_GRACE_US = 10 * GLib.USEC_PER_SEC;

export class NewelleClient {
    constructor(settings, onStateChanged) {
        this._settings = settings;
        this._onStateChanged = onStateChanged;
        this._cancellable = new Gio.Cancellable();
        this._window = null;
        this._running = false;
        this._runningSince = 0;
        this._starting = false;
        this._failed = false;
        this._startTimeoutId = 0;
        this._toggleTimeoutId = 0;

        settings.connectObject(
            'changed::keep-above', () => this._applyWindowSettings(),
            'changed::all-workspaces', () => this._applyWindowSettings(), this);

        global.display.connectObject('window-created',
            (_display, window) => this._watchWindow(window, false), this);
        for (const window of global.display.list_all_windows())
            this._watchWindow(window, true);

        this._nameWatchId = Gio.bus_watch_name(
            Gio.BusType.SESSION, APP_ID, Gio.BusNameWatcherFlags.NONE,
            () => {
                this._running = true;
                this._runningSince = GLib.get_monotonic_time();
            },
            () => {
                const crashedWhileStarting = this._running && this._starting;
                this._running = false;
                if (crashedWhileStarting)
                    this._finishStart('Newelle stopped while opening');
                else
                    this._failed = false;
                this._updateState();
            });

        this._updateState();
    }

    destroy() {
        this._cancellable.cancel();
        this._clearTimeouts();
        Gio.bus_unwatch_name(this._nameWatchId);
        this._settings.disconnectObject(this);
        global.display.disconnectObject(this);
        for (const window of global.display.list_all_windows())
            this._unwatchWindow(window);

        if (this._window) {
            if (this._settings.get_boolean('keep-above'))
                this._window.unmake_above();
            if (this._settings.get_boolean('all-workspaces'))
                this._window.unstick();
            this._window = null;
        }
    }

    // Opens, focuses or minimizes the Mini Window. A minimized window still
    // exists: toggling it over D-Bus would replace it, so that only happens
    // when there is none.
    toggle() {
        if (this._starting)
            return;

        if (!this._window)
            this._open();
        else if (!this._window.minimized && this._window.has_focus())
            this._window.minimize();
        else
            this._activateWindow();
    }

    _open() {
        this._starting = true;
        this._failed = false;
        this._startTimeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT, START_TIMEOUT_S, () => {
                this._startTimeoutId = 0;
                this._finishStart('Newelle did not open its Mini Window');
                return GLib.SOURCE_REMOVE;
            });
        this._updateState();

        const upFor = GLib.get_monotonic_time() - this._runningSince;
        if (!this._running || upFor < STARTUP_GRACE_US) {
            this._launch();
            return;
        }

        // A reply does not prove that a window opened, so only the timeout
        // decides whether to fall back.
        this._toggleTimeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT, TOGGLE_TIMEOUT_S, () => {
                this._toggleTimeoutId = 0;
                this._launch();
                return GLib.SOURCE_REMOVE;
            });
        Gio.DBus.session.call(
            APP_ID, OBJECT_PATH, 'org.gtk.Actions', 'Activate',
            new GLib.Variant('(sava{sv})', ['toggle_mini_window', [], {}]),
            null, Gio.DBusCallFlags.NO_AUTO_START, -1, this._cancellable,
        ).catch(e => {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                console.warn(`Newelle Orb: ${e.message}`);
        });
    }

    _launch() {
        const app = Shell.AppSystem.get_default().lookup_app(`${APP_ID}.desktop`);
        if (app)
            app.launch_action('mini-window', 0, -1);
        else
            this._finishStart('Newelle is not installed');
    }

    _finishStart(error = null) {
        this._clearTimeouts();
        this._starting = false;
        this._failed = error !== null;
        if (error)
            Main.notifyError('Newelle Orb', error);
        this._updateState();
    }

    _clearTimeouts() {
        for (const id of ['_startTimeoutId', '_toggleTimeoutId']) {
            if (this[id])
                GLib.source_remove(this[id]);
            this[id] = 0;
        }
    }

    // Window properties can arrive after window-created, so each new window is
    // watched until its first frame, and Newelle's windows until they close.
    _watchWindow(window, shown) {
        if (window.is_override_redirect())
            return;

        const update = () => {
            if (this._window !== window &&
                this._isMiniWindow(window, shown && this._starting)) {
                this._window = window;
                this._failed = false;
                this._applyWindowSettings();
                this._updateState();
            }
            if (this._window === window && shown && this._starting) {
                this._finishStart();
                this._activateWindow();
            }
            if (shown && !this._isNewelleWindow(window))
                this._unwatchWindow(window);
        };

        window.connectObject(
            'notify::title', update,
            'notify::wm-class', update,
            'notify::gtk-application-id', update,
            'notify::minimized', () => {
                if (this._window === window && !window.minimized)
                    this._applyWindowSettings();
            },
            'unmanaging', () => {
                this._unwatchWindow(window);
                if (this._window === window) {
                    this._window = null;
                    this._updateState();
                }
            }, this);
        if (!shown) {
            window.get_compositor_private()?.connectObject('first-frame', () => {
                shown = true;
                update();
            }, this);
        }
        update();
    }

    _unwatchWindow(window) {
        window.disconnectObject(this);
        window.get_compositor_private()?.disconnectObject(this);
    }

    _isNewelleWindow(window) {
        return [
            window.get_sandboxed_app_id(),
            window.get_gtk_application_id(),
            window.get_wm_class(),
        ].some(id => WINDOW_IDS.includes(id));
    }

    // `opening` allows an unknown title for a window that appears while the
    // orb is opening one, in case Newelle's translations have changed.
    _isMiniWindow(window, opening) {
        // Only Newelle's main windows export a window object path.
        if (!this._isNewelleWindow(window) || window.get_gtk_window_object_path())
            return false;

        return MINI_TITLES.has(window.get_title()) ||
            (opening && window.get_window_type() === Meta.WindowType.NORMAL &&
             !window.get_transient_for());
    }

    _applyWindowSettings() {
        if (!this._window)
            return;

        // unmake_above() also raises the window, so only call it on a change.
        const above = this._settings.get_boolean('keep-above');
        if (above)
            this._window.make_above();
        else if (this._window.is_above())
            this._window.unmake_above();

        if (this._settings.get_boolean('all-workspaces'))
            this._window.stick();
        else
            this._window.unstick();
    }

    _activateWindow() {
        if (this._window.minimized)
            this._window.unminimize();
        Main.activateWindow(this._window, global.display.get_current_time_roundtrip());
    }

    _updateState() {
        if (this._starting)
            this._onStateChanged('starting');
        else if (this._window)
            this._onStateChanged('open');
        else
            this._onStateChanged(this._failed ? 'error' : 'idle');
    }
}
