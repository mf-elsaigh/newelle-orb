// SPDX-License-Identifier: GPL-3.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const APP_ID = 'io.github.qwersyk.Newelle';
const OBJECT_PATH = '/io/github/qwersyk/Newelle';

export default class NewelleOrbPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        window.add(page);

        const addGroup = title => {
            const group = new Adw.PreferencesGroup({title});
            page.add(group);
            return group;
        };
        const addButton = (group, title, label, onClicked) => {
            const button = new Gtk.Button({label, valign: Gtk.Align.CENTER});
            button.connect('clicked', onClicked);
            const row = new Adw.ActionRow({title, activatable_widget: button});
            row.add_suffix(button);
            group.add(row);
            return button;
        };
        const addSpin = (group, title, key) => {
            const [min, max] = settings.settings_schema.get_key(key)
                .get_range().deepUnpack()[1].deepUnpack();
            const row = Adw.SpinRow.new_with_range(min, max, 1);
            row.title = title;
            settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            group.add(row);
        };
        const addSwitch = (group, title, key) => {
            const row = new Adw.SwitchRow({title});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            group.add(row);
        };

        const orb = addGroup('Orb');
        addSpin(orb, 'Size', 'orb-size');
        addSpin(orb, 'Opacity (%)', 'orb-opacity');
        addSwitch(orb, 'Hide in fullscreen', 'hide-in-fullscreen');
        addSwitch(orb, 'Hide in overview', 'hide-in-overview');
        addButton(orb, 'Position', 'Reset', () => {
            for (const key of ['orb-monitor', 'orb-x', 'orb-y'])
                settings.reset(key);
        });

        const mini = addGroup('Mini Window');
        addSwitch(mini, 'Keep on top', 'keep-above');
        addSwitch(mini, 'Show on all workspaces', 'all-workspaces');

        const newelle = addGroup('Newelle');
        const open = addButton(newelle, 'Newelle settings', 'Open', () => {
            Gio.DBus.session.call(
                APP_ID, OBJECT_PATH, 'org.gtk.Actions', 'Activate',
                new GLib.Variant('(sava{sv})', ['settings', [], {}]),
                null, Gio.DBusCallFlags.NO_AUTO_START, -1, null,
                (connection, result) => {
                    try {
                        connection.call_finish(result);
                    } catch (e) {
                        console.warn(`Newelle Orb: ${e.message}`);
                    }
                });
        });
        const watchId = Gio.bus_watch_name(
            Gio.BusType.SESSION, APP_ID, Gio.BusNameWatcherFlags.NONE,
            () => (open.sensitive = true),
            () => (open.sensitive = false));
        window.connect('close-request', () => {
            Gio.bus_unwatch_name(watchId);
            return false;
        });
    }
}
