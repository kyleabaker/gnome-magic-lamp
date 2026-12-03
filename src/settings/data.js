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

export const EFFECT_OPTIONS = Object.freeze(['default', 'sine']);

export const DEFAULT_SETTINGS = Object.freeze({
  EFFECT: 'default',
  DURATION: 400,
  EASE_OUT: false,
  X_TILES: 20,
  Y_TILES: 20,
  ENABLE_LOGGING: false,
});

export const SETTING_RANGES = Object.freeze({
  DURATION: Object.freeze({ min: 100, max: 1000 }),
  X_TILES: Object.freeze({ min: 3, max: 50 }),
  Y_TILES: Object.freeze({ min: 3, max: 50 }),
});

/**
 * Create the settings data object for the extension and preferences window.
 *
 * @param {object} settings - Gio.Settings instance.
 * @returns {Record<string, { get: () => any, set: (v: any) => void }>} Settings data accessor object.
 */
export function createSettingsData(settings) {
  const stringKeys = [['EFFECT', 'effect']];

  const doubleKeys = [
    ['DURATION', 'duration'],
    ['X_TILES', 'x-tiles'],
    ['Y_TILES', 'y-tiles'],
  ];

  const booleanKeys = [
    ['EASE_OUT', 'ease-out'],
    ['ENABLE_LOGGING', 'enable-logging'],
  ];

  const data = {};

  for (const [prop, key] of stringKeys) {
    data[prop] = {
      get: () => settings?.get_string?.(key) ?? DEFAULT_SETTINGS[prop],
      set: (v) =>
        settings?.set_string?.(key, String(v ?? DEFAULT_SETTINGS[prop])),
    };
  }

  for (const [prop, key] of doubleKeys) {
    data[prop] = {
      get: () => settings?.get_double?.(key) ?? DEFAULT_SETTINGS[prop],
      set: (v) => {
        const num = Number(v);
        settings?.set_double?.(
          key,
          Number.isFinite(num) ? num : DEFAULT_SETTINGS[prop]
        );
      },
    };
  }

  for (const [prop, key] of booleanKeys) {
    data[prop] = {
      get: () => settings?.get_boolean?.(key) ?? DEFAULT_SETTINGS[prop],
      set: (v) => settings?.set_boolean?.(key, Boolean(v)),
    };
  }

  return data;
}
