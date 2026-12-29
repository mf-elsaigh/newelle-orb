// SPDX-License-Identifier: GPL-3.0-or-later
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {NewelleClient} from './newelle.js';
import {Orb} from './orb.js';

export default class NewelleOrbExtension extends Extension {
    enable() {
        const settings = this.getSettings();
        this._orb = new Orb(settings, () => this._client.toggle());
        this._client = new NewelleClient(settings, state => this._orb.setState(state));
    }

    disable() {
        this._client?.destroy();
        this._client = null;
        this._orb?.destroy();
        this._orb = null;
    }
}
