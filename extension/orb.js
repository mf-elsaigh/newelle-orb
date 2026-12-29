// SPDX-License-Identifier: GPL-3.0-or-later
// The floating button: looks, placement, dragging and clicking.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const APP_ICON = 'io.github.qwersyk.Newelle-symbolic';
const ACTIVATE_KEYS = [
    Clutter.KEY_Return, Clutter.KEY_KP_Enter, Clutter.KEY_ISO_Enter, Clutter.KEY_space,
];

const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

export const Orb = GObject.registerClass(
class NewelleOrb extends St.Bin {
    constructor(settings, onActivate) {
        super({
            style_class: 'newelle-orb',
            reactive: true,
            can_focus: true,
            track_hover: true,
            accessible_role: Atk.Role.PUSH_BUTTON,
            accessible_name: 'Newelle',
            child: new St.Icon({
                icon_name: APP_ICON,
                fallback_icon_name: 'chat-message-new-symbolic',
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            }),
        });

        this._settings = settings;
        this._onActivate = onActivate;
        this._cancellable = new Gio.Cancellable();
        this._press = null;
        this._state = null;
        this._theme = St.ThemeContext.get_for_stage(global.stage);

        this._addToChrome();
        // Makes the orb reachable with Ctrl+Alt+Tab.
        Main.ctrlAltTabManager.addGroup(this, 'Newelle', APP_ICON);

        this.connect('event', (_actor, event) => this._onEvent(event));
        this.connect('destroy', () => {
            this._cancellable.cancel();
            this._endPress();
        });
        settings.connectObject(
            'changed::hide-in-fullscreen', () => {
                this._endPress();
                Main.layoutManager.removeChrome(this);
                this.show();
                this._addToChrome();
            },
            'changed', () => this._sync(), this);
        this._theme.connectObject('notify::scale-factor', () => this._sync(), this);
        global.display.connectObject('workareas-changed', () => this._sync(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this._sync(), this);
        Main.overview.connectObject(
            'showing', () => this._sync(),
            'hidden', () => this._sync(), this);
        this._sync();
    }

    setState(state) {
        if (this._state)
            this.remove_style_class_name(this._state);
        this._state = state;
        this.add_style_class_name(state);
    }

    _addToChrome() {
        Main.layoutManager.addTopChrome(this, {
            trackFullscreen: this._settings.get_boolean('hide-in-fullscreen'),
        });
    }

    _sync() {
        const size = this._settings.get_int('orb-size');
        this.child.icon_size = Math.round(size * 0.55);
        this.set_size(size * this._theme.scale_factor, size * this._theme.scale_factor);

        // Not done with `visible`, which the layout manager controls when
        // tracking fullscreen windows.
        const hidden = Main.overview.visible && this._settings.get_boolean('hide-in-overview');
        this.opacity = hidden ? 0 : Math.round(this._settings.get_int('orb-opacity') * 2.55);
        this.reactive = !hidden;
        this.can_focus = !hidden;
        if (hidden)
            this._endPress();

        if (!this._press)
            this._place();
    }

    // Until the saved monitor is back, uses the primary one without saving it.
    _place() {
        const {monitors, primaryIndex} = Main.layoutManager;
        const connector = this._settings.get_string('orb-monitor');
        let index = connector
            ? global.backend.get_monitor_manager().get_monitor_for_connector(connector) : -1;
        if (!monitors[index])
            index = primaryIndex;
        if (!monitors[index])
            return;

        const area = Main.layoutManager.getWorkAreaForMonitor(index);
        this.set_position(
            Math.round(area.x + this._settings.get_double('orb-x') * (area.width - this.width)),
            Math.round(area.y + this._settings.get_double('orb-y') * (area.height - this.height)));
    }

    async _savePosition() {
        const {index} = this._monitorAt(this.x + this.width / 2, this.y + this.height / 2);
        const area = Main.layoutManager.getWorkAreaForMonitor(index);
        const x = clamp((this.x - area.x) / (area.width - this.width), 0, 1);
        const y = clamp((this.y - area.y) / (area.height - this.height), 0, 1);

        try {
            const connector = await this._getConnector(index);
            this._settings.set_string('orb-monitor', connector);
            this._settings.set_double('orb-x', x);
            this._settings.set_double('orb-y', y);
        } catch (e) {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                console.warn(`Newelle Orb: position not saved: ${e.message}`);
        }
    }

    // GNOME 48 can map a connector to a monitor index but not the reverse.
    async _getConnector(index) {
        const reply = await Gio.DBus.session.call(
            'org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig',
            'org.gnome.Mutter.DisplayConfig', 'GetCurrentState',
            null, null, Gio.DBusCallFlags.NONE, -1, this._cancellable);
        const [, monitors] = reply.recursiveUnpack();
        const manager = global.backend.get_monitor_manager();
        return monitors.map(([[connector]]) => connector)
            .find(connector => manager.get_monitor_for_connector(connector) === index) ?? '';
    }

    _monitorAt(x, y) {
        return Main.layoutManager.findMonitorForPoint(x, y) ?? Main.layoutManager.primaryMonitor;
    }

    _onEvent(event) {
        const type = event.type();
        if (type === Clutter.EventType.KEY_PRESS) {
            if (!ACTIVATE_KEYS.includes(event.get_key_symbol()))
                return Clutter.EVENT_PROPAGATE;
            global.stage.set_key_focus(null);
            this._onActivate();
            return Clutter.EVENT_STOP;
        }

        // On X11 every touch also arrives as emulated pointer events.
        const sequence = event.get_event_sequence();
        if (sequence && !Meta.is_wayland_compositor())
            return Clutter.EVENT_PROPAGATE;
        const slot = sequence?.get_slot() ?? -1;

        switch (type) {
        case Clutter.EventType.BUTTON_PRESS:
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            // falls through
        case Clutter.EventType.TOUCH_BEGIN: {
            this._endPress();
            const [x, y] = event.get_coords();
            this._press = {
                slot, x, y,
                offsetX: x - this.x,
                offsetY: y - this.y,
                dragging: false,
                grab: global.stage.grab(this),
            };
            return Clutter.EVENT_STOP;
        }

        case Clutter.EventType.MOTION:
        case Clutter.EventType.TOUCH_UPDATE:
            if (this._press?.slot !== slot)
                return Clutter.EVENT_PROPAGATE;
            this._drag(...event.get_coords());
            return Clutter.EVENT_STOP;

        case Clutter.EventType.BUTTON_RELEASE:
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            // falls through
        case Clutter.EventType.TOUCH_END: {
            if (this._press?.slot !== slot)
                return Clutter.EVENT_PROPAGATE;
            const {dragging} = this._press;
            this._endPress();
            if (dragging)
                this._savePosition();
            else
                this._onActivate();
            return Clutter.EVENT_STOP;
        }

        case Clutter.EventType.TOUCH_CANCEL:
            if (this._press?.slot === slot) {
                this._endPress();
                this._place();
            }
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _drag(x, y) {
        const press = this._press;
        const threshold = St.Settings.get().drag_threshold * this._theme.scale_factor;
        press.dragging ||= Math.hypot(x - press.x, y - press.y) > threshold;
        if (!press.dragging)
            return;

        const area = Main.layoutManager.getWorkAreaForMonitor(this._monitorAt(x, y).index);
        this.set_position(
            Math.round(clamp(x - press.offsetX, area.x, area.x + area.width - this.width)),
            Math.round(clamp(y - press.offsetY, area.y, area.y + area.height - this.height)));
    }

    _endPress() {
        this._press?.grab.dismiss();
        this._press = null;
    }
});
