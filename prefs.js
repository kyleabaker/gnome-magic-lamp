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
'use strict';

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {
  createSettingsData,
  DEFAULT_SETTINGS,
  EFFECT_OPTIONS,
  SETTING_RANGES,
} from './src/settings/data.js';

/**
 * Preferences window for GNOME Magic Lamp
 */
export default class Prefs extends ExtensionPreferences {
  /**
   * Fill preferences window
   *
   * @param {Adw.PreferencesWindow} window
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
      settingsData.DURATION,
      SETTING_RANGES.DURATION.min,
      SETTING_RANGES.DURATION.max,
      0
    );
    const easeOutSwitch = this.addBooleanSwitch(
      group1,
      'Ease Out',
      settingsData.EASE_OUT
    );
    page.add(group1);

    // Group 2: Tile grid
    const group2 = Adw.PreferencesGroup.new();
    group2.set_title('Tile Resolution');
    const xTilesSlider = this.addSlider(
      group2,
      'X Tiles',
      settingsData.X_TILES,
      SETTING_RANGES.X_TILES.min,
      SETTING_RANGES.X_TILES.max,
      0
    );
    const yTilesSlider = this.addSlider(
      group2,
      'Y Tiles',
      settingsData.Y_TILES,
      SETTING_RANGES.Y_TILES.min,
      SETTING_RANGES.Y_TILES.max,
      0
    );
    page.add(group2);

    // Settings group 3: Logging & Reset
    const group3 = Adw.PreferencesGroup.new();
    const enableLoggingSwitch = this.addBooleanSwitch(
      group3,
      'Enable Logging',
      settingsData.ENABLE_LOGGING
    );

    const controls = {
      effectComboRow,
      durationSlider,
      easeOutSwitch,
      xTilesSlider,
      yTilesSlider,
      enableLoggingSwitch,
    };

    const syncControlsFromSettings = () => {
      const effectIndex = EFFECT_OPTIONS.indexOf(settingsData.EFFECT.get());
      const resolvedIndex = effectIndex >= 0 ? effectIndex : 0;
      if (effectComboRow.get_selected() !== resolvedIndex) {
        effectComboRow.set_selected(resolvedIndex);
      }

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
    };

    this.addResetRow(group3, settingsData, syncControlsFromSettings);
    page.add(group3);

    const changedId = settings?.connect?.('changed', syncControlsFromSettings);
    if (changedId && typeof window.connect === 'function') {
      window.connect('close-request', () => {
        settings?.disconnect?.(changedId);
        return false;
      });
    }

    window.add(page);
    return controls;
  }

  /**
   * Add a standard Libadwaita reset row instead of walking private window internals.
   *
   * @param {Adw.PreferencesGroup} group
   * @param {Object} settingsData
   * @param {Function} onReset
   */
  addResetRow(group, settingsData, onReset) {
    const button = new Gtk.Button({
      label: 'Reset',
      valign: Gtk.Align.CENTER,
      tooltip_text: 'Reset to Defaults',
    });

    button.connect('clicked', () => {
      settingsData.EFFECT.set(DEFAULT_SETTINGS.EFFECT);
      settingsData.DURATION.set(DEFAULT_SETTINGS.DURATION);
      settingsData.EASE_OUT.set(DEFAULT_SETTINGS.EASE_OUT);
      settingsData.X_TILES.set(DEFAULT_SETTINGS.X_TILES);
      settingsData.Y_TILES.set(DEFAULT_SETTINGS.Y_TILES);
      settingsData.ENABLE_LOGGING.set(DEFAULT_SETTINGS.ENABLE_LOGGING);
      onReset();
    });

    const row = Adw.ActionRow.new();
    row.set_title('Reset to Defaults');
    row.add_suffix(button);
    row.set_activatable_widget?.(button);
    group.add(row);

    return button;
  }

  /**
   * Add slider
   *
   * @param {Adw.PreferencesGroup} group
   * @param {string} labelText
   * @param {{ get: Function, set: Function }} settingAccessor
   * @param {number} lower
   * @param {number} upper
   * @param {number} decimalDigits
   */
  addSlider(group, labelText, settingAccessor, lower, upper, decimalDigits) {
    const scale = new Gtk.Scale({
      digits: decimalDigits,
      adjustment: new Gtk.Adjustment({
        lower,
        upper,
        step_increment: 1,
        page_increment: 10,
      }),
      value_pos: Gtk.PositionType.RIGHT,
      hexpand: true,
      halign: Gtk.Align.END,
    });
    scale.set_draw_value(true);
    const currentValue = Number(settingAccessor.get());
    scale.set_value(Number.isFinite(currentValue) ? currentValue : lower);
    scale.set_size_request(200, -1);

    scale.connect('value-changed', (sw) => {
      const newval = sw.get_value();
      if (newval !== settingAccessor.get()) {
        settingAccessor.set(newval);
      }
    });

    const row = Adw.ActionRow.new();
    row.set_title(labelText);
    row.add_suffix(scale);
    row.set_activatable_widget?.(scale);
    group.add(row);

    return scale;
  }

  /**
   * Add Libadwaita combo row backed by Gtk.StringList (replaces deprecated Gtk.ComboBoxText).
   *
   * @param {Adw.PreferencesGroup} group
   * @param {string} labelText
   * @param {{ get: Function, set: Function }} settingAccessor
   * @param {readonly string[]} values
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
   * Add boolean switch
   *
   * @param {Adw.PreferencesGroup} group
   * @param {string} labelText
   * @param {{ get: Function, set: Function }} settingAccessor
   */
  addBooleanSwitch(group, labelText, settingAccessor) {
    const gtkSwitch = new Gtk.Switch({ hexpand: true, halign: Gtk.Align.END });
    gtkSwitch.set_active(Boolean(settingAccessor.get()));
    gtkSwitch.set_valign(Gtk.Align.CENTER);

    gtkSwitch.connect('state-set', (sw, state) => {
      const newval = typeof state === 'boolean' ? state : sw.get_active();
      if (newval !== settingAccessor.get()) {
        settingAccessor.set(newval);
      }
      return false;
    });

    const row = Adw.ActionRow.new();
    row.set_title(labelText);
    row.add_suffix(gtkSwitch);
    row.set_activatable_widget?.(gtkSwitch);
    group.add(row);

    return gtkSwitch;
  }
}
