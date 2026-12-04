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
import Shell from 'gi://Shell';
import St from 'gi://St';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { createSettingsData } from './src/settings/data.js';

import { MagicLampMinimizeEffect } from './src/effects/minimize.js';
import { MagicLampUnminimizeEffect } from './src/effects/unminimize.js';
import { logger } from './src/utils/logger.js';
import {
  completeWindowManagerMinimize,
  completeWindowManagerUnminimize,
  findDashIconForWindow,
  isPrivilegedModalActive,
  patchWindowManagerHooks,
  resolveMonitorForWindow,
  restoreWindowManagerHooks,
} from './src/utils/shellCompat.js';

const MINIMIZE_EFFECT_NAME = 'minimize-magic-lamp-effect';
const UNMINIMIZE_EFFECT_NAME = 'unminimize-magic-lamp-effect';
const MAX_CONCURRENT_EFFECTS = 6;

/**
 * https://github.com/GNOME/gnome-shell/blob/master/js/ui/windowManager.js
 */
export default class GnomeMagicLampExtension extends Extension {
  /**
   * Whether diagnostic journal logging is currently enabled in GSettings.
   *
   * @returns {boolean}
   */
  get ENABLE_LOGGING() {
    return Boolean(this.settingsData?.ENABLE_LOGGING?.get?.());
  }

  /**
   * Initializes settings, atomically patches GNOME Shell window manager hooks,
   * and connects window transition signals (`minimize`, `unminimize`, `kill-window-effects`).
   */
  enable() {
    this.settingsData = createSettingsData(this.getSettings());
    this._activeEffects = new Set();

    if (typeof global.window_manager?.connect === 'function') {
      if (this._patchWindowManager()) {
        try {
          this._connectWindowSignals();
        } catch (err) {
          this._disconnectWindowSignals();
          this._restoreWindowManager();
          logger.error(
            this.ENABLE_LOGGING,
            '[enable] Failed to connect window manager signals',
            err
          );
        }
      }
    } else {
      logger.warn(
        this.ENABLE_LOGGING,
        '[enable] global.window_manager is unavailable; skipping hooks.'
      );
    }

    logger.log(this.ENABLE_LOGGING, 'Extension enabled.');
  }

  /**
   * Disconnects window manager signals, safely tears down all active Magic Lamp
   * effects without triggering `meta_window.unminimize()`, and unconditionally
   * restores stock GNOME Shell window manager hooks inside a `finally` block.
   */
  disable() {
    logger.log(this.ENABLE_LOGGING, 'Extension disabled.');

    this._disconnectWindowSignals();

    try {
      global.get_window_actors?.()?.forEach((actor) => {
        if (!actor) return;
        try {
          this._removeEffects(actor, { skipMetaUnminimize: true });
        } catch (err) {
          logger.error(
            this.ENABLE_LOGGING,
            '[disable] Actor cleanup failed',
            err
          );
        }
      });

      if (this._activeEffects) {
        for (const effect of [...this._activeEffects]) {
          try {
            effect._skipMetaUnminimize = true;
            effect.destroy();
          } catch (err) {
            logger.error(
              this.ENABLE_LOGGING,
              '[disable] Effect destroy failed',
              err
            );
          }
        }
      }
    } finally {
      this._activeEffects?.clear();
      this._activeEffects = null;
      this._restoreWindowManager();
      this.settingsData = null;
    }
  }

  /**
   * Atomically patches private `Main.wm` minimize/unminimize animation hooks.
   *
   * @returns {boolean} True when all required hooks were patched.
   */
  _patchWindowManager() {
    return patchWindowManagerHooks(Main.wm, this.ENABLE_LOGGING);
  }

  /**
   * Restores previously patched `Main.wm` hooks.
   */
  _restoreWindowManager() {
    restoreWindowManagerHooks(Main.wm);
  }

  /**
   * Connects `Shell.WM` minimize, unminimize, and `kill-window-effects` signals.
   */
  _connectWindowSignals() {
    if (typeof global.window_manager?.connect !== 'function') {
      logger.warn(
        this.ENABLE_LOGGING,
        '[connectWindowSignals] global.window_manager is unavailable.'
      );
      return;
    }

    this._minimizeId = global.window_manager.connect('minimize', (e, actor) => {
      this._handleWindowTransition(actor, {
        effectName: MINIMIZE_EFFECT_NAME,
        EffectClass: MagicLampMinimizeEffect,
        completeFallback: completeWindowManagerMinimize,
        skipMetaUnminimize: true,
        showBeforeEffect: false,
      });
    });

    this._unminimizeId = global.window_manager.connect(
      'unminimize',
      (e, actor) => {
        this._handleWindowTransition(actor, {
          effectName: UNMINIMIZE_EFFECT_NAME,
          EffectClass: MagicLampUnminimizeEffect,
          completeFallback: completeWindowManagerUnminimize,
          skipMetaUnminimize: false,
          showBeforeEffect: true,
        });
      }
    );

    this._killEffectsId = global.window_manager.connect(
      'kill-window-effects',
      (_wm, actor) => {
        this._removeEffects(actor, { skipMetaUnminimize: true });
      }
    );
  }

  /**
   * Attaches a Magic Lamp `Clutter.DeformEffect` to `actor` for a minimize or unminimize
   * transition, or delegates immediately to Mutter's stock completion callback when
   * animations are suppressed (Overview visible, active modal grab, inactive workspace,
   * accessibility `enable-animations` disabled, or concurrent effect cap reached).
   *
   * Invariant: `completeFallback(Main.wm, actor)` (or the effect's `destroy_actor` hook)
   * MUST be invoked exactly once per `Shell.WM` signal emission to balance Mutter's
   * internal `minimize_in_progress` / `unminimize_in_progress` reference count.
   *
   * @param {Meta.WindowActor} actor - Compositor window actor undergoing transition.
   * @param {object} options - Transition configuration.
   * @param {string} options.effectName - Unique Clutter effect slot name on `actor`.
   * @param {typeof import('./src/abstract/common.js').AbstractCommonMagicLampEffect} options.EffectClass - Concrete effect subclass.
   * @param {(wm: object, actor: Meta.WindowActor) => void} options.completeFallback - Direct `Shell.WM` completion callback.
   * @param {boolean} options.skipMetaUnminimize - Suppresses `meta_window.unminimize()` when canceling an in-flight unminimize.
   * @param {boolean} options.showBeforeEffect - Whether to ensure `actor.show()` before starting deformation.
   */
  _handleWindowTransition(
    actor,
    {
      effectName,
      EffectClass,
      completeFallback,
      skipMetaUnminimize,
      showBeforeEffect,
    }
  ) {
    if (!actor) return;

    this._removeEffects(actor, { skipMetaUnminimize });

    const activeWs = global.workspace_manager?.get_active_workspace?.();
    const onActiveWs =
      !activeWs ||
      !actor.meta_window ||
      Boolean(actor.meta_window.is_on_all_workspaces?.()) ||
      (typeof actor.meta_window.located_on_workspace === 'function'
        ? Boolean(actor.meta_window.located_on_workspace(activeWs))
        : true);
    const animationsEnabled = St.Settings?.get?.()?.enable_animations ?? true;

    if (
      Main.overview?.visible ||
      isPrivilegedModalActive(Main, Shell.ActionMode) ||
      !animationsEnabled ||
      !onActiveWs ||
      (this._activeEffects?.size ?? 0) >= MAX_CONCURRENT_EFFECTS
    ) {
      if (showBeforeEffect && onActiveWs) actor.show?.();
      completeFallback(Main.wm, actor);
      return;
    }

    if (showBeforeEffect) actor.show?.();

    let effect = null;
    try {
      effect = new EffectClass({
        settingsData: this.settingsData,
        getIcon: () => this._getIcon(actor),
        onDestroy: (destroyedEffect) => {
          this._activeEffects?.delete(destroyedEffect);
        },
      });
      this._activeEffects?.add(effect);
      actor.add_effect_with_name(effectName, effect);
    } catch (err) {
      if (effect) {
        this._activeEffects?.delete(effect);
        effect.destroy?.();
      }
      logger.error(this.ENABLE_LOGGING, `Failed to attach ${effectName}`, err);
      if (!effect?._completed) {
        completeFallback(Main.wm, actor);
      }
    }
  }

  /**
   * Disconnects all `global.window_manager` signal handlers registered during `enable()`.
   */
  _disconnectWindowSignals() {
    if (this._minimizeId) {
      global.window_manager?.disconnect?.(this._minimizeId);
      this._minimizeId = null;
    }

    if (this._unminimizeId) {
      global.window_manager?.disconnect?.(this._unminimizeId);
      this._unminimizeId = null;
    }

    if (this._killEffectsId) {
      global.window_manager?.disconnect?.(this._killEffectsId);
      this._killEffectsId = null;
    }
  }

  /**
   * Resolves the target icon geometry rectangle for `actor` in global stage coordinates.
   * Priority order:
   * 1. Native `meta_window.get_icon_geometry()` (set by Dash-to-Dock, Dash-to-Panel,
   *    or GNOME Classic Window List for the window's actual taskbar icon).
   * 2. Live Overview Dash icon via `_findDashIconForActor(actor)`.
   * 3. Bottom-center fallback on the window's resolved monitor.
   *
   * @param {Meta.WindowActor} actor - Window actor being animated.
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  _getIcon(actor) {
    if (!actor?.meta_window) {
      logger.log(
        this.ENABLE_LOGGING,
        '[getIcon] Resolved default immediately, no meta window available'
      );
      return { x: 0, y: 0, width: 0, height: 0 };
    }

    const loggingEnabled = this.ENABLE_LOGGING;
    const windowLabel = loggingEnabled
      ? actor.meta_window.get_wm_class?.() || 'Window'
      : '';

    // Prefer native window manager icon geometry (published by docks/panels per monitor)
    const [hasIcon, icon] = actor.meta_window.get_icon_geometry?.() || [
      false,
      null,
    ];
    if (hasIcon && icon && icon.width > 0 && icon.height > 0) {
      if (loggingEnabled) {
        logger.log(
          true,
          `[getIcon] "${windowLabel}" Resolved via window manager icon geometry`
        );
      }
      return {
        x: icon.x,
        y: icon.y,
        width: icon.width,
        height: icon.height,
      };
    }

    // Fall back to live Overview Dash icon lookup
    const dashIcon = this._findDashIconForActor(actor);
    if (dashIcon) {
      if (loggingEnabled) {
        logger.log(
          true,
          `[getIcon] "${windowLabel}" Resolved via live dash: x=${dashIcon.x}, y=${dashIcon.y}`
        );
      }
      return dashIcon;
    }

    // Fall back to bottom-center of the window's monitor
    const monitor = resolveMonitorForWindow(
      Main.layoutManager,
      actor.meta_window
    );
    if (!monitor) {
      if (loggingEnabled) {
        logger.log(
          true,
          `[getIcon] "${windowLabel}" Falling back to non-monitor default`
        );
      }
      return { x: 0, y: 0, width: 0, height: 0 };
    }

    if (loggingEnabled) {
      logger.log(
        true,
        `[getIcon] "${windowLabel}" Falling back to monitor bottom-center`
      );
    }
    return {
      x: monitor.x + monitor.width / 2,
      y: monitor.y + monitor.height,
      width: 0,
      height: 0,
    };
  }

  /**
   * Probes GNOME Shell's Overview Dash for the icon matching `actor.meta_window`.
   *
   * @param {Meta.WindowActor} actor - Window actor being resolved.
   * @returns {{ x: number, y: number, width: number, height: number } | null}
   */
  _findDashIconForActor(actor) {
    return findDashIconForWindow(
      Main.overview,
      Shell.WindowTracker.get_default?.(),
      actor?.meta_window,
      this.ENABLE_LOGGING
    );
  }

  /**
   * Destroys any active Magic Lamp minimize or unminimize effects on `actor`.
   *
   * @param {Meta.WindowActor} actor - Target window actor.
   * @param {object} [options] - Cleanup options.
   * @param {boolean} [options.skipMetaUnminimize=false] - Suppresses `meta_window.unminimize()` during teardown.
   */
  _removeEffects(actor, { skipMetaUnminimize = false } = {}) {
    if (!actor) return;

    const minimizeEffect = actor.get_effect(MINIMIZE_EFFECT_NAME);
    if (minimizeEffect) minimizeEffect.destroy();

    const unminimizeEffect = actor.get_effect(UNMINIMIZE_EFFECT_NAME);
    if (unminimizeEffect) {
      if (skipMetaUnminimize) unminimizeEffect._skipMetaUnminimize = true;
      unminimizeEffect.destroy();
    }
  }
}
