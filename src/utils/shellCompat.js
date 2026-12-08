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
import { formatWindowTag, logger } from './logger.js';

/**
 * Isolates and guards private GNOME Shell API interactions (`Main.wm._shouldAnimateActor`,
 * `Main.wm._shellwm.completed_minimize`, `Main.wm._shellwm.completed_unminimize`, and
 * `Main.overview.dash._box` / `_redisplay`) so upstream GNOME Shell changes degrade
 * gracefully with diagnostic warnings rather than throwing uncaught exceptions.
 */

const MINIMIZE_CALLER_NAMES = new Set(['_minimizeWindow', '_unminimizeWindow']);
const V8_STACK_FRAME_RE = /^[ \t]+at[ \t]+([^\s(]+)(?:[ \t\r(]|$)/;

/**
 * Checks whether a single stack trace line corresponds to an exact
 * `_minimizeWindow` or `_unminimizeWindow` call frame in either
 * SpiderMonkey (`fn@...`) or V8 (`at [Obj.]fn (...)`) format.
 *
 * @param {string} line - Single line from `Error.prototype.stack`.
 * @returns {boolean} True when the line is a minimize/unminimize caller frame.
 */
function isMinimizeCallerLine(line) {
  if (
    line.startsWith('_minimizeWindow@') ||
    line.startsWith('_unminimizeWindow@')
  ) {
    return true;
  }

  const match = V8_STACK_FRAME_RE.exec(line);
  if (!match) return false;

  const caller = match[1];
  const dotIndex = caller.lastIndexOf('.');
  if (dotIndex === 0) return false;
  const fnName = dotIndex > 0 ? caller.slice(dotIndex + 1) : caller;
  return MINIMIZE_CALLER_NAMES.has(fnName);
}

/**
 * Normalizes a boolean or getter callback into a live logging check function.
 *
 * @param {boolean | (() => boolean)} isLoggingEnabled - Logging flag or getter.
 * @returns {() => boolean} Live boolean logging predicate.
 */
function resolveLoggingCheck(isLoggingEnabled) {
  return typeof isLoggingEnabled === 'function'
    ? () => Boolean(isLoggingEnabled())
    : () => Boolean(isLoggingEnabled);
}

/**
 * Returns the first `Error.prototype.stack` line matching an exact
 * `_minimizeWindow` or `_unminimizeWindow` call frame, or `null`.
 *
 * @param {string} stack - Stack trace text.
 * @returns {string | null} Matching stack frame line or `null`.
 */
function findMinimizeCallerLine(stack) {
  for (const line of stack.split('\n')) {
    if (isMinimizeCallerLine(line)) return line.trim();
  }
  return null;
}

const COMPLETION_METHODS = Object.freeze([
  'completed_minimize',
  'completed_unminimize',
]);

/**
 * Wraps a single `Shell.WM` completion hook (`completed_minimize` or
 * `completed_unminimize`) with a coexistence-safe `_active` flag and lexical
 * pass-through to the original function so co-installed extensions retain a
 * working delegate if Magic Lamp disables first.
 *
 * @param {object} shellwm - `Main.wm._shellwm` instance.
 * @param {'completed_minimize' | 'completed_unminimize'} method - Method name to wrap.
 * @param {() => boolean} checkLogging - Live logging predicate.
 */
function patchCompletionMethod(shellwm, method, checkLogging) {
  const origKey = `original_${method}`;
  const wrapperKey = `_magicLamp_${method}_wrapper`;
  const current = shellwm[method];

  if (current?._isMagicLampNoop) {
    current._active = true;
    current._checkLogging = checkLogging;
    shellwm[wrapperKey] = current;
    if (!shellwm[origKey] && typeof current._origMethod === 'function') {
      shellwm[origKey] = current._origMethod;
    }
    return;
  }

  const origMethod = current;
  if (!shellwm[origKey]) {
    shellwm[origKey] = origMethod;
  }
  const wrapper = (actor) => {
    if (!wrapper._active) {
      return origMethod.call(shellwm, actor);
    }
    if (wrapper._checkLogging?.()) {
      logger.log(true, `[wm] noop ${method} win=${formatWindowTag(actor)}`);
    }
    return undefined;
  };
  wrapper._isMagicLampNoop = true;
  wrapper._active = true;
  wrapper._checkLogging = checkLogging;
  wrapper._origMethod = origMethod;
  shellwm[wrapperKey] = wrapper;
  shellwm[method] = wrapper;
}

/**
 * Deactivates and restores a single wrapped `Shell.WM` completion hook without
 * clobbering another extension's outer wrapper.
 *
 * @param {object} shellwm - `Main.wm._shellwm` instance.
 * @param {'completed_minimize' | 'completed_unminimize'} method - Method name to restore.
 */
function restoreCompletionMethod(shellwm, method) {
  const origKey = `original_${method}`;
  const wrapperKey = `_magicLamp_${method}_wrapper`;

  if (shellwm[wrapperKey]) {
    shellwm[wrapperKey]._active = false;
    shellwm[wrapperKey]._checkLogging = null;
    shellwm[wrapperKey] = null;
  }

  if (typeof shellwm[origKey] === 'function') {
    if (shellwm[method]?._isMagicLampNoop) {
      shellwm[method]._active = false;
      shellwm[method]._checkLogging = null;
      shellwm[method] = shellwm[origKey];
    }
    shellwm[origKey] = null;
  }
}

/**
 * Checks whether `actor` belongs to the currently active workspace (or is sticky).
 * Returns `true` when workspace state or `meta_window` is unavailable.
 *
 * @param {object | null | undefined} actor - Window actor.
 * @param {object | null | undefined} workspaceManager - `global.workspace_manager`.
 * @returns {boolean} True when `actor` should be considered on the active workspace.
 */
export function isActorOnActiveWorkspace(actor, workspaceManager) {
  const activeWs = workspaceManager?.get_active_workspace?.();
  const metaWindow = actor?.meta_window;
  if (!activeWs || !metaWindow) return true;
  if (metaWindow.is_on_all_workspaces?.()) return true;
  if (typeof metaWindow.located_on_workspace === 'function') {
    return Boolean(metaWindow.located_on_workspace(activeWs));
  }
  return true;
}

/**
 * Patches private GNOME Shell window manager animation hooks atomically to suppress
 * stock minimize/unminimize animations while the Magic Lamp effect runs.
 * Only patches when all required hooks exist as functions on the target objects.
 *
 * @param {object} wm - `Main.wm` instance.
 * @param {boolean | (() => boolean)} [isLoggingEnabled=false] - Whether diagnostic logging is enabled (or live getter).
 * @returns {boolean} True when all required WM hooks were patched atomically.
 */
export function patchWindowManagerHooks(wm, isLoggingEnabled = false) {
  const checkLogging = resolveLoggingCheck(isLoggingEnabled);
  const shellwm = wm?._shellwm;
  if (
    typeof wm?._shouldAnimateActor !== 'function' ||
    !COMPLETION_METHODS.every(
      (method) => typeof shellwm?.[method] === 'function'
    )
  ) {
    logger.warn(
      checkLogging(),
      '[shellCompat] Required Main.wm / _shellwm hooks unavailable; skipping patch.'
    );
    return false;
  }

  const reused = Boolean(wm._shouldAnimateActor._isMagicLampWrapper);
  if (reused) {
    wm._shouldAnimateActor._active = true;
    wm._shouldAnimateActor._checkLogging = checkLogging;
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
        if (stack) {
          const matchedLine = findMinimizeCallerLine(stack);
          if (matchedLine) {
            if (wrappedShouldAnimateActor._checkLogging?.()) {
              logger.log(
                true,
                `[wm] suppress _shouldAnimateActor win=${formatWindowTag(actor)} frame=${matchedLine}`
              );
            }
            return false;
          }
          if (
            /minimize/i.test(stack) &&
            wrappedShouldAnimateActor._checkLogging?.()
          ) {
            const top = stack
              .split('\n')
              .slice(0, 3)
              .map((s) => s.trim())
              .join(' | ');
            logger.warn(
              true,
              `[wm] unmatched minimize caller win=${formatWindowTag(actor)} stack=${top}`
            );
          }
        }
      }
      return origShouldAnimate.call(wm, actor, types);
    };
    wrappedShouldAnimateActor._isMagicLampWrapper = true;
    wrappedShouldAnimateActor._active = true;
    wrappedShouldAnimateActor._checkLogging = checkLogging;
    wrappedShouldAnimateActor._origShouldAnimate = origShouldAnimate;
    wm._magicLampShouldAnimateWrapper = wrappedShouldAnimateActor;
    wm._shouldAnimateActor = wrappedShouldAnimateActor;
  }

  for (const method of COMPLETION_METHODS) {
    patchCompletionMethod(shellwm, method, checkLogging);
  }

  if (checkLogging()) {
    const shouldName = wm.original_shouldAnimateActor?.name || 'anon';
    const minName = shellwm.original_completed_minimize?.name || 'anon';
    const unminName = shellwm.original_completed_unminimize?.name || 'anon';
    logger.log(
      true,
      `[wm] patched reused=${reused} should=${shouldName} min=${minName} unmin=${unminName}`
    );
  }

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
    wm._magicLampShouldAnimateWrapper._checkLogging = null;
    wm._magicLampShouldAnimateWrapper = null;
  }

  if (typeof wm.original_shouldAnimateActor === 'function') {
    if (wm._shouldAnimateActor?._isMagicLampWrapper) {
      wm._shouldAnimateActor._active = false;
      wm._shouldAnimateActor._checkLogging = null;
      wm._shouldAnimateActor = wm.original_shouldAnimateActor;
    }
    wm.original_shouldAnimateActor = null;
  }

  const shellwm = wm._shellwm;
  if (!shellwm) return;

  for (const method of COMPLETION_METHODS) {
    restoreCompletionMethod(shellwm, method);
  }
}

/**
 * Invokes the original (or fallback) GNOME Shell completion hook for the given
 * window transition method (`completed_minimize` or `completed_unminimize`).
 *
 * @param {object} wm - `Main.wm` instance.
 * @param {'completed_minimize' | 'completed_unminimize'} methodName - Shell.WM completion method name.
 * @param {object} actor - Window actor completing transition.
 * @param {boolean} [isLoggingEnabled=false] - Whether diagnostic logging is enabled.
 * @param {number | null} [traceId=null] - Optional transition trace identifier.
 */
export function completeWindowManagerTransition(
  wm,
  methodName,
  actor,
  isLoggingEnabled = false,
  traceId = null
) {
  const shellwm = wm?._shellwm;
  if (!shellwm) {
    if (isLoggingEnabled) {
      const prefix = traceId ? `[tx#${traceId}] ` : '';
      logger.warn(
        true,
        `${prefix}[wm] skip ${methodName}: _shellwm unavailable`
      );
    }
    return;
  }

  const origKey = `original_${methodName}`;
  const hasOrig = typeof shellwm[origKey] === 'function';
  const hasMethod = typeof shellwm[methodName] === 'function';
  if (isLoggingEnabled) {
    const prefix = traceId ? `[tx#${traceId}] ` : '';
    const usedKey = hasOrig ? origKey : hasMethod ? methodName : 'none';
    const hookReplaced = Boolean(
      hasMethod && !shellwm[methodName]._isMagicLampNoop
    );
    logger.log(
      true,
      `${prefix}[wm] call ${usedKey} win=${formatWindowTag(actor)} replaced=${hookReplaced}`
    );
  }

  if (hasOrig) {
    shellwm[origKey].call(shellwm, actor);
  } else if (hasMethod) {
    shellwm[methodName].call(shellwm, actor);
  }
}

/**
 * Invokes the original (or fallback) GNOME Shell minimize completion hook
 * so Mutter finishes hiding the window actor.
 *
 * @param {object} wm - `Main.wm` instance.
 * @param {object} actor - Window actor being minimized.
 * @param {boolean} [isLoggingEnabled=false] - Whether diagnostic logging is enabled.
 * @param {number | null} [traceId=null] - Optional transition trace identifier.
 */
export function completeWindowManagerMinimize(
  wm,
  actor,
  isLoggingEnabled = false,
  traceId = null
) {
  completeWindowManagerTransition(
    wm,
    'completed_minimize',
    actor,
    isLoggingEnabled,
    traceId
  );
}

/**
 * Invokes the original (or fallback) GNOME Shell unminimize completion hook
 * so Mutter finishes restoring the window actor.
 *
 * @param {object} wm - `Main.wm` instance.
 * @param {object} actor - Window actor being unminimized.
 * @param {boolean} [isLoggingEnabled=false] - Whether diagnostic logging is enabled.
 * @param {number | null} [traceId=null] - Optional transition trace identifier.
 */
export function completeWindowManagerUnminimize(
  wm,
  actor,
  isLoggingEnabled = false,
  traceId = null
) {
  completeWindowManagerTransition(
    wm,
    'completed_unminimize',
    actor,
    isLoggingEnabled,
    traceId
  );
}

/**
 * Resolves the monitor geometry rectangle hosting `metaWindow`, falling back
 * to `primaryMonitor` and then `monitors[0]` when the window's monitor index
 * is unavailable or out of bounds.
 *
 * @param {object} layoutManager - `Main.layoutManager` instance.
 * @param {object} metaWindow - `Meta.Window` instance.
 * @returns {{ x: number, y: number, width: number, height: number } | null}
 */
export function resolveMonitorForWindow(layoutManager, metaWindow) {
  const monitorIndex = metaWindow?.get_monitor?.() ?? 0;
  return (
    layoutManager?.monitors?.[monitorIndex] ||
    layoutManager?.primaryMonitor ||
    layoutManager?.monitors?.[0] ||
    null
  );
}

/**
 * Determines whether a privileged GNOME Shell modal (system modal dialog such as
 * Polkit authentication, or lock/unlock/login screen) is currently active.
 * Benign Shell UI grabs (dock popups, menus, Alt+Tab switcher) also increment
 * `Main.modalCount` and must not suppress window animations.
 *
 * @param {object} main - `Main` module namespace (`modalCount`, `actionMode`, `modalActorFocusStack`).
 * @param {object} [actionModes] - `Shell.ActionMode` flags enum.
 * @returns {boolean} True when a privileged modal grab is active.
 */
export function isPrivilegedModalActive(main, actionModes) {
  if ((main?.modalCount ?? 0) <= 0) return false;

  const privilegedMask =
    (actionModes?.SYSTEM_MODAL ?? 0) |
    (actionModes?.LOCK_SCREEN ?? 0) |
    (actionModes?.UNLOCK_SCREEN ?? 0) |
    (actionModes?.LOGIN_SCREEN ?? 0);

  if (privilegedMask === 0 || typeof main?.actionMode !== 'number') {
    return true;
  }

  if ((main.actionMode & privilegedMask) !== 0) {
    return true;
  }

  if (Array.isArray(main.modalActorFocusStack)) {
    return main.modalActorFocusStack.some(
      (record) =>
        typeof record?.actionMode === 'number' &&
        (record.actionMode & privilegedMask) !== 0
    );
  }

  return false;
}

/**
 * Triggers `dash._redisplay()` only when the dash container currently has no children.
 *
 * @param {object} dash - `Main.overview.dash` instance.
 * @param {object} dashBox - Dash child container (`_box` or `_dashContainer`).
 * @param {boolean} isLoggingEnabled - Whether diagnostic logging is enabled.
 */
function ensureDashPopulated(dash, dashBox, isLoggingEnabled) {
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
}

/**
 * Extracts a validated, allocated screen rectangle from a Dash icon actor.
 *
 * @param {object} dashElement - Candidate Dash icon element.
 * @returns {{ x: number, y: number, width: number, height: number } | null}
 */
function getAllocatedDashRect(dashElement) {
  const pos = dashElement.get_transformed_position?.();
  if (!Array.isArray(pos) || pos.length < 2) return null;

  const [x, y] = pos;
  const width = dashElement.get_width?.() ?? 0;
  const height = dashElement.get_height?.() ?? 0;
  const hasValidOrigin =
    x !== 0 ||
    y !== 0 ||
    (typeof dashElement.has_allocation === 'function' &&
      Boolean(dashElement.has_allocation()));

  if (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    hasValidOrigin &&
    width > 0 &&
    height > 0
  ) {
    return { x, y, width, height };
  }

  return null;
}

/**
 * Returns `dashElement`'s allocated rectangle when it matches `windowAppId` or `pid`.
 *
 * @param {object} dashElement - Candidate Dash icon element.
 * @param {string | null | undefined} windowAppId - Resolved desktop app ID.
 * @param {number} pid - Validated positive integer PID, or `0` if unavailable.
 * @returns {{ x: number, y: number, width: number, height: number } | null}
 */
function getDashIconRectForWindow(dashElement, windowAppId, pid) {
  const app =
    dashElement?._delegate?.app ??
    dashElement?.child?._delegate?.app ??
    dashElement?.child?.app ??
    dashElement?.app;
  const appId = app?.get_id?.();

  const matches =
    (windowAppId && appId === windowAppId) ||
    (pid && app?.get_pids?.()?.includes?.(pid));
  if (!matches) return null;

  return getAllocatedDashRect(dashElement);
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

  ensureDashPopulated(dash, dashBox, isLoggingEnabled);

  const windowApp = windowTracker?.get_window_app?.(metaWindow);
  const windowAppId = windowApp?.get_id?.();
  const rawPid = metaWindow.get_pid?.();
  const pid = Number.isInteger(rawPid) && rawPid > 0 ? rawPid : 0;
  if (!windowAppId && !pid) return null;

  const dashChildren = dashBox.get_children() || [];
  for (const dashElement of dashChildren) {
    const rect = getDashIconRectForWindow(dashElement, windowAppId, pid);
    if (rect) return rect;
  }

  return null;
}
