/*
 * GNOME Magic Lamp for GNOME Shell
 *
 * Copyright (C) 2020
 *     Mauro Pepe <https://github.com/hermes83/compiz-alike-magic-lamp-effect>
 * Copyright (C) 2025
 *     Kyle Baker <https://github.com/kyleabaker/gnome-magic-lamp>
 *
 * This file is part of the gnome-shell extension gnome-magic-lamp.
 *
 * gnome-shell extension gnome-magic-lamp is free software: you can
 * redistribute it and/or modify it under the terms of the GNU
 * General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option)
 * any later version.
 *
 * gnome-shell extension gnome-magic-lamp is distributed in the hope that it
 * will be useful, but WITHOUT ANY WARRANTY; without even the
 * implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR
 * PURPOSE.  See the GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with gnome-shell extension gnome-magic-lamp.  If not, see
 * <http://www.gnu.org/licenses/>.
 */
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {
  createSettingsData,
  DEFAULT_SETTINGS,
  EFFECT_OPTIONS,
  SETTING_RANGES,
} from './src/settings/data.js';

/**
 * Preferences window for GNOME Magic Lamp.
 */
export default class Prefs extends ExtensionPreferences {
  /**
   * Builds and attaches the Libadwaita preferences page to `window`.
   * Keeps all GTK/Adw widget references scoped locally (never retained on `this`)
   * and binds numeric/boolean settings directly via `Gio.Settings.bind`.
   *
   * @param {Adw.PreferencesWindow} window - Preferences window provided by GNOME Shell.
   * @returns {object} Map of created preference controls (for testing/inspection).
   */
  fillPreferencesWindow(window) {
    const settings = this.getSettings();
    const settingsData = createSettingsData(settings);

    const width = 750;
    const height = 500;
    window.set_default_size(width, height);

    const page = Adw.PreferencesPage.new();
    page.set_title('GNOME Magic Lamp');

    // Group 1: Animation type and duration
    const group1 = Adw.PreferencesGroup.new();
    group1.set_title('Animation');
    const effectComboRow = this.addComboRow(
      group1,
      'Effect',
      settingsData.EFFECT,
      EFFECT_OPTIONS
    );
    const durationSlider = this.addSlider(
      group1,
      'Duration (ms)',
      settings,
      'duration',
      settingsData.DURATION,
      SETTING_RANGES.DURATION.min,
      SETTING_RANGES.DURATION.max,
      0
    );
    const easeOutSwitch = this.addSwitchRow(
      group1,
      'Ease Out',
      settings,
      'ease-out',
      settingsData.EASE_OUT
    );
    page.add(group1);

    // Group 2: Tile grid
    const group2 = Adw.PreferencesGroup.new();
    group2.set_title('Tile Resolution');
    const xTilesSlider = this.addSlider(
      group2,
      'X Tiles',
      settings,
      'x-tiles',
      settingsData.X_TILES,
      SETTING_RANGES.X_TILES.min,
      SETTING_RANGES.X_TILES.max,
      0
    );
    const yTilesSlider = this.addSlider(
      group2,
      'Y Tiles',
      settings,
      'y-tiles',
      settingsData.Y_TILES,
      SETTING_RANGES.Y_TILES.min,
      SETTING_RANGES.Y_TILES.max,
      0
    );
    page.add(group2);

    // Group 3: Diagnostics
    const diagnosticsGroup = new Adw.PreferencesGroup({
      title: 'Diagnostics',
    });
    const enableLoggingSwitch = this.addSwitchRow(
      diagnosticsGroup,
      'Enable Logging',
      settings,
      'enable-logging',
      settingsData.ENABLE_LOGGING,
      'Write verbose debug logs to the GNOME Shell journal.'
    );

    const syncEffectFromSettings = () => {
      const effectIndex = EFFECT_OPTIONS.indexOf(settingsData.EFFECT.get());
      const resolvedIndex = effectIndex >= 0 ? effectIndex : 0;
      if (effectComboRow.get_selected() !== resolvedIndex) {
        effectComboRow.set_selected(resolvedIndex);
      }
    };

    const syncUnboundControls = () => {
      syncEffectFromSettings();
      if (typeof settings?.bind !== 'function') {
        const duration = settingsData.DURATION.get();
        if (durationSlider.get_value() !== duration) {
          durationSlider.set_value(duration);
        }
        const easeOut = Boolean(settingsData.EASE_OUT.get());
        if (easeOutSwitch.get_active() !== easeOut) {
          easeOutSwitch.set_active(easeOut);
        }
        const xTiles = settingsData.X_TILES.get();
        if (xTilesSlider.get_value() !== xTiles) {
          xTilesSlider.set_value(xTiles);
        }
        const yTiles = settingsData.Y_TILES.get();
        if (yTilesSlider.get_value() !== yTiles) {
          yTilesSlider.set_value(yTiles);
        }
        const enableLogging = Boolean(settingsData.ENABLE_LOGGING.get());
        if (enableLoggingSwitch.get_active() !== enableLogging) {
          enableLoggingSwitch.set_active(enableLogging);
        }
      }
    };

    this.addResetRow(
      diagnosticsGroup,
      settings,
      settingsData,
      syncUnboundControls
    );
    page.add(diagnosticsGroup);

    const changedSignal =
      typeof settings?.bind === 'function' ? 'changed::effect' : 'changed';
    const changedId = settings?.connect?.(
      changedSignal,
      typeof settings?.bind === 'function'
        ? syncEffectFromSettings
        : syncUnboundControls
    );
    if (changedId && typeof window.connect === 'function') {
      window.connect('close-request', () => {
        settings?.disconnect?.(changedId);
        return false;
      });
    }

    window.add(page);
    return {
      effectComboRow,
      durationSlider,
      easeOutSwitch,
      xTilesSlider,
      yTilesSlider,
      enableLoggingSwitch,
    };
  }

  /**
   * Appends a standard `Adw.ActionRow` with a suffix widget to `group`.
   *
   * @param {Adw.PreferencesGroup} group - Target preferences group.
   * @param {string} title - Row title.
   * @param {Gtk.Widget} widget - Suffix widget to attach and mark activatable.
   * @param {string} [subtitle] - Optional row subtitle.
   * @returns {Adw.ActionRow} Created row.
   */
  _appendActionRow(group, title, widget, subtitle) {
    const row = new Adw.ActionRow({
      title,
      ...(subtitle ? { subtitle } : {}),
    });
    row.add_suffix(widget);
    row.set_activatable_widget(widget);
    group.add(row);
    return row;
  }

  /**
   * Adds a standard Libadwaita reset row that resets all schema keys to defaults.
   *
   * @param {Adw.PreferencesGroup} group - Target preferences group.
   * @param {Gio.Settings} settings - Extension GSettings instance.
   * @param {Record<string, { get: Function, set: Function }>} settingsData - Settings accessor map.
   * @param {() => void} onReset - Post-reset synchronization callback.
   * @returns {Gtk.Button} Created reset button.
   */
  addResetRow(group, settings, settingsData, onReset) {
    const button = new Gtk.Button({
      label: 'Reset to Defaults',
      valign: Gtk.Align.CENTER,
    });
    button.add_css_class('destructive-action');

    button.connect('clicked', () => {
      const schemaKeys = settings?.settings_schema?.list_keys?.();
      if (
        Array.isArray(schemaKeys) &&
        schemaKeys.length > 0 &&
        typeof settings.reset === 'function'
      ) {
        for (const key of schemaKeys) {
          settings.reset(key);
        }
      } else {
        for (const [prop, accessor] of Object.entries(settingsData)) {
          accessor.set(DEFAULT_SETTINGS[prop]);
        }
      }
      onReset?.();
    });

    this._appendActionRow(
      group,
      'Restore Default Configuration',
      button,
      'Reset all animation, tile resolution, and logging preferences to their defaults.'
    );
    return button;
  }

  /**
   * Adds a slider row bound bidirectionally to a numeric GSettings key via `Gio.Settings.bind`.
   *
   * @param {Adw.PreferencesGroup} group - Target preferences group.
   * @param {string} labelText - Row title.
   * @param {Gio.Settings} settings - Extension GSettings instance.
   * @param {string} key - GSettings key name.
   * @param {{ get: Function, set: Function }} settingAccessor - Fallback settings accessor.
   * @param {number} lower - Lower bound.
   * @param {number} upper - Upper bound.
   * @param {number} decimalDigits - Number of displayed decimal digits.
   * @returns {Gtk.Scale} Created scale widget.
   */
  addSlider(
    group,
    labelText,
    settings,
    key,
    settingAccessor,
    lower,
    upper,
    decimalDigits
  ) {
    const adjustment = new Gtk.Adjustment({
      lower,
      upper,
      step_increment: 1,
      page_increment: 10,
    });
    const scale = new Gtk.Scale({
      digits: decimalDigits,
      adjustment,
      value_pos: Gtk.PositionType.RIGHT,
      hexpand: true,
      halign: Gtk.Align.END,
    });
    scale.set_draw_value(true);
    scale.set_size_request(200, -1);

    if (typeof settings?.bind === 'function') {
      settings.bind(key, adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
    } else {
      const currentValue = Number(settingAccessor.get());
      scale.set_value(Number.isFinite(currentValue) ? currentValue : lower);
      scale.connect('value-changed', (sw) => {
        const newval = sw.get_value();
        if (newval !== settingAccessor.get()) {
          settingAccessor.set(newval);
        }
      });
    }

    this._appendActionRow(group, labelText, scale);
    return scale;
  }

  /**
   * Adds a Libadwaita combo row backed by `Gtk.StringList`.
   *
   * @param {Adw.PreferencesGroup} group - Target preferences group.
   * @param {string} labelText - Row title.
   * @param {{ get: Function, set: Function }} settingAccessor - String setting accessor.
   * @param {readonly string[]} values - Ordered list of valid option values.
   * @returns {Adw.ComboRow} Created combo row.
   */
  addComboRow(group, labelText, settingAccessor, values) {
    const model = Gtk.StringList.new([...values]);
    const row = new Adw.ComboRow({
      title: labelText,
      model,
    });

    const currentIndex = values.indexOf(settingAccessor.get());
    row.set_selected(currentIndex >= 0 ? currentIndex : 0);

    row.connect('notify::selected', () => {
      const selected = values[row.get_selected()];
      if (selected && selected !== settingAccessor.get()) {
        settingAccessor.set(selected);
      }
    });

    group.add(row);
    return row;
  }

  /**
   * Adds a Libadwaita switch row (`Adw.SwitchRow`) bound bidirectionally to a boolean
   * GSettings key via `Gio.Settings.bind`.
   *
   * @param {Adw.PreferencesGroup} group - Target preferences group.
   * @param {string} labelText - Row title.
   * @param {Gio.Settings} settings - Extension GSettings instance.
   * @param {string} key - GSettings key name.
   * @param {{ get: Function, set: Function }} settingAccessor - Fallback boolean accessor.
   * @param {string} [subtitle] - Optional row subtitle.
   * @returns {Adw.SwitchRow} Created switch row.
   */
  addSwitchRow(group, labelText, settings, key, settingAccessor, subtitle) {
    const row = new Adw.SwitchRow({
      title: labelText,
      ...(subtitle ? { subtitle } : {}),
    });

    if (typeof settings?.bind === 'function') {
      settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    } else {
      row.set_active(Boolean(settingAccessor.get()));
      row.connect('notify::active', () => {
        const newval = Boolean(row.get_active());
        if (newval !== settingAccessor.get()) {
          settingAccessor.set(newval);
        }
      });
    }

    group.add(row);
    return row;
  }
}
