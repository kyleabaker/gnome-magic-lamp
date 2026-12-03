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
'use strict';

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
 * Conditional console logger gated by the extension's `enable-logging` setting.
 */
export const logger = {
  log: (isEnabled, message) => {
    if (!isEnabled) return;
    console.log(`${PREFIX} ${sanitizeLogText(message)}`);
  },

  debug: (isEnabled, message) => {
    if (!isEnabled) return;
    console.debug(`${PREFIX} ${sanitizeLogText(message)}`);
  },

  info: (isEnabled, message) => {
    if (!isEnabled) return;
    console.info(`${PREFIX} ${sanitizeLogText(message)}`);
  },

  warn: (isEnabled, message) => {
    if (!isEnabled) return;
    console.warn(`${PREFIX} ${sanitizeLogText(message)}`);
  },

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
