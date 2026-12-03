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
 * will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with gnome-shell extension gnome-magic-lamp.  If not, see
 * <http://www.gnu.org/licenses/>.
 */
'use strict';

import { logger } from './logger.js';

/**
 * Isolates and guards private GNOME Shell API interactions (`Main.wm._shouldAnimateActor`,
 * `Main.wm._shellwm.completed_minimize`, `Main.wm._shellwm.completed_unminimize`, and
 * `Main.overview.dash._box` / `_redisplay`) so upstream GNOME Shell changes degrade
 * gracefully with diagnostic warnings rather than throwing uncaught exceptions.
 */

const MINIMIZE_CALLER_RE =
  /(?:^|\n)(?:_(?:un)?minimizeWindow@|\s+at\s+(?:[^\s(]+\.)?_(?:un)?minimizeWindow(?:\s|\())/;

/**
 * Patches private GNOME Shell window manager animation hooks atomically to suppress
 * stock minimize/unminimize animations while the Magic Lamp effect runs.
 * Only patches when all required hooks exist as functions on the target objects.
 *
 * @param {object} wm - `Main.wm` instance.
 * @param {boolean} isLoggingEnabled - Whether diagnostic logging is enabled.
 * @returns {boolean} True when all required WM hooks were patched atomically.
 */
export function patchWindowManagerHooks(wm, isLoggingEnabled = false) {
  const shellwm = wm?._shellwm;
  if (
    typeof wm?._shouldAnimateActor !== 'function' ||
    typeof shellwm?.completed_minimize !== 'function' ||
    typeof shellwm?.completed_unminimize !== 'function'
  ) {
    logger.warn(
      isLoggingEnabled,
      '[shellCompat] Required Main.wm / _shellwm hooks unavailable; skipping patch.'
    );
    return false;
  }

  if (wm._shouldAnimateActor._isMagicLampWrapper) {
    wm._shouldAnimateActor._active = true;
    wm._magicLampShouldAnimateWrapper = wm._shouldAnimateActor;
    if (
      !wm.original_shouldAnimateActor &&
      typeof wm._shouldAnimateActor._origShouldAnimate === 'function'
    ) {
      wm.original_shouldAnimateActor =
        wm._shouldAnimateActor._origShouldAnimate;
    }
  } else {
    const origShouldAnimate = wm._shouldAnimateActor;
    if (!wm.original_shouldAnimateActor) {
      wm.original_shouldAnimateActor = origShouldAnimate;
    }
    const wrappedShouldAnimateActor = (actor, types) => {
      if (wrappedShouldAnimateActor._active) {
        const stack = new Error().stack;
        if (stack && MINIMIZE_CALLER_RE.test(stack)) {
          return false;
        }
      }
      return origShouldAnimate.call(wm, actor, types);
    };
    wrappedShouldAnimateActor._isMagicLampWrapper = true;
    wrappedShouldAnimateActor._active = true;
    wrappedShouldAnimateActor._origShouldAnimate = origShouldAnimate;
    wm._magicLampShouldAnimateWrapper = wrappedShouldAnimateActor;
    wm._shouldAnimateActor = wrappedShouldAnimateActor;
  }

  if (!shellwm.original_completed_minimize) {
    shellwm.original_completed_minimize = shellwm.completed_minimize;
  }
  shellwm.completed_minimize = () => {};

  if (!shellwm.original_completed_unminimize) {
    shellwm.original_completed_unminimize = shellwm.completed_unminimize;
  }
  shellwm.completed_unminimize = () => {};

  return true;
}

/**
 * Restores previously patched GNOME Shell window manager hooks.
 *
 * @param {object} wm - `Main.wm` instance.
 */
export function restoreWindowManagerHooks(wm) {
  if (!wm) return;

  if (wm._magicLampShouldAnimateWrapper) {
    wm._magicLampShouldAnimateWrapper._active = false;
    wm._magicLampShouldAnimateWrapper = null;
  }

  if (typeof wm.original_shouldAnimateActor === 'function') {
    if (wm._shouldAnimateActor?._isMagicLampWrapper) {
      wm._shouldAnimateActor._active = false;
      wm._shouldAnimateActor = wm.original_shouldAnimateActor;
    }
    wm.original_shouldAnimateActor = null;
  }

  const shellwm = wm._shellwm;
  if (!shellwm) return;

  if (typeof shellwm.original_completed_minimize === 'function') {
    shellwm.completed_minimize = shellwm.original_completed_minimize;
    shellwm.original_completed_minimize = null;
  }

  if (typeof shellwm.original_completed_unminimize === 'function') {
    shellwm.completed_unminimize = shellwm.original_completed_unminimize;
    shellwm.original_completed_unminimize = null;
  }
}

/**
 * Invokes the original (or fallback) GNOME Shell minimize completion hook
 * so Mutter finishes hiding the window actor.
 *
 * @param {object} wm - `Main.wm` instance.
 * @param {object} actor - Window actor being minimized.
 */
export function completeWindowManagerMinimize(wm, actor) {
  const shellwm = wm?._shellwm;
  if (!shellwm) return;

  if (typeof shellwm.original_completed_minimize === 'function') {
    shellwm.original_completed_minimize(actor);
  } else if (typeof shellwm.completed_minimize === 'function') {
    shellwm.completed_minimize(actor);
  }
}

/**
 * Invokes the original (or fallback) GNOME Shell unminimize completion hook
 * so Mutter finishes restoring the window actor.
 *
 * @param {object} wm - `Main.wm` instance.
 * @param {object} actor - Window actor being unminimized.
 */
export function completeWindowManagerUnminimize(wm, actor) {
  const shellwm = wm?._shellwm;
  if (!shellwm) return;

  if (typeof shellwm.original_completed_unminimize === 'function') {
    shellwm.original_completed_unminimize(actor);
  } else if (typeof shellwm.completed_unminimize === 'function') {
    shellwm.completed_unminimize(actor);
  }
}

/**
 * Resolves the screen rectangle of the GNOME Shell Dash icon associated with `metaWindow`.
 * Probes private dash internals (`_box` / `_dashContainer`, `_redisplay`, `_delegate.app`)
 * defensively and returns `null` when unavailable or unallocated.
 *
 * @param {object} overview - `Main.overview` instance.
 * @param {object} windowTracker - `Shell.WindowTracker.get_default()` instance.
 * @param {object} metaWindow - `Meta.Window` instance.
 * @param {boolean} isLoggingEnabled - Whether diagnostic logging is enabled.
 * @returns {{ x: number, y: number, width: number, height: number } | null}
 */
export function findDashIconForWindow(
  overview,
  windowTracker,
  metaWindow,
  isLoggingEnabled = false
) {
  if (!overview?.dash || !metaWindow) return null;

  const dash = overview.dash;
  const dashBox = dash._box ?? dash._dashContainer;
  if (!dashBox || typeof dashBox.get_children !== 'function') {
    logger.warn(
      isLoggingEnabled,
      '[shellCompat] Main.overview.dash container (_box) is unavailable.'
    );
    return null;
  }

  try {
    if ((dashBox.get_children()?.length ?? 0) === 0) {
      dash._redisplay?.();
    }
  } catch (e) {
    logger.warn(
      isLoggingEnabled,
      `[shellCompat] Dash redisplay failed: ${e?.message ?? e}`
    );
  }

  const windowApp = windowTracker?.get_window_app?.(metaWindow);
  const windowAppId = windowApp?.get_id?.();
  const pid = metaWindow.get_pid?.();
  if (!windowAppId && !pid) return null;

  const dashChildren = dashBox.get_children() || [];
  for (const dashElement of dashChildren) {
    const app =
      dashElement?._delegate?.app ??
      dashElement?.child?._delegate?.app ??
      dashElement?.child?.app ??
      dashElement?.app;
    const appId = app?.get_id?.();

    if (
      (windowAppId && appId === windowAppId) ||
      (pid && app?.get_pids?.()?.includes?.(pid))
    ) {
      const pos = dashElement.get_transformed_position?.();
      if (Array.isArray(pos) && pos.length >= 2) {
        const [x, y] = pos;
        const width = dashElement.get_width?.() ?? 0;
        const height = dashElement.get_height?.() ?? 0;

        if (
          Number.isFinite(x) &&
          Number.isFinite(y) &&
          (x !== 0 || y !== 0) &&
          width > 0 &&
          height > 0
        ) {
          return { x, y, width, height };
        }
      }
    }
  }

  return null;
}
