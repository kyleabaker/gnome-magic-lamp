/*
 * GNOME Magic Lamp for GNOME Shell
 *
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
const PREFIX = '[GnomeMagicLamp]';

/**
 * Strip ASCII/C1 control characters (including CR, LF, NUL, and ESC/ANSI sequences)
 * and cap log payload length to prevent journal/terminal escape injection.
 *
 * @param {*} value - Raw log payload.
 * @returns {string} Sanitized single-line string.
 */
function sanitizeLogText(value) {
  return (
    String(value)
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
      .slice(0, 256)
  );
}

/**
 * Creates a conditional console logging method for the given console level.
 *
 * @param {'log' | 'debug' | 'info' | 'warn'} level - Console method name.
 * @returns {(isEnabled: boolean, message: *) => void} Gated logger function.
 */
function createLogMethod(level) {
  return (isEnabled, message) => {
    if (!isEnabled) return;
    console[level](`${PREFIX} ${sanitizeLogText(message)}`);
  };
}

/**
 * Builds a privacy-safe window identifier (`wmClass#id`) without reading
 * sensitive window titles (`meta_window.get_title()`).
 *
 * @param {object} actor - Window actor or nullish value.
 * @returns {string} Non-sensitive identifier suitable for diagnostic logs.
 */
export function formatWindowTag(actor) {
  const metaWin = actor?.meta_window;
  if (!metaWin) return 'no-window';
  const wmClass = metaWin.get_wm_class?.() || 'Window';
  const winId = metaWin.get_id?.();
  return winId !== undefined && winId !== null
    ? `${wmClass}#${winId}`
    : wmClass;
}

/**
 * Formats attached Clutter effect names/types on `actor` as a compact string.
 *
 * @param {object} actor - Window actor or nullish value.
 * @returns {string} Comma-separated effect labels (or `'none'` / `'?'`).
 */
export function formatActorEffects(actor) {
  if (typeof actor?.get_effects !== 'function') return '?';
  const effects = actor.get_effects();
  if (!Array.isArray(effects) || effects.length === 0) return 'none';
  return effects
    .map(
      (fx) =>
        fx?.name ||
        fx?.constructor?.$gtype?.name ||
        fx?.constructor?.name ||
        '?'
    )
    .join(',');
}

/**
 * Conditional console logger gated by the extension's `enable-logging` setting.
 */
export const logger = {
  log: createLogMethod('log'),
  debug: createLogMethod('debug'),
  info: createLogMethod('info'),
  warn: createLogMethod('warn'),

  error: (isEnabled, message, exception = null) => {
    if (!isEnabled) return;
    const safeMessage = sanitizeLogText(message);
    if (exception !== null && exception !== undefined) {
      console.error(`${PREFIX} ${safeMessage}:\n${sanitizeLogText(exception)}`);
    } else {
      console.error(`${PREFIX} ${safeMessage}`);
    }
  },
};
