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
import {
  formatActorEffects,
  formatWindowTag,
  logger,
} from './src/utils/logger.js';
import {
  completeWindowManagerMinimize,
  completeWindowManagerUnminimize,
  findDashIconForWindow,
  isActorOnActiveWorkspace,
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
    this._traceSeq = 0;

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

    if (this.ENABLE_LOGGING) {
      logger.log(true, 'Extension enabled.');
      this._logMonitorLayout();
    }
  }

  /**
   * Logs configured monitor geometry, scale factors, and primary index when enabled.
   */
  _logMonitorLayout() {
    const monitors = Main.layoutManager?.monitors;
    if (!Array.isArray(monitors)) return;
    const primaryIdx = Main.layoutManager?.primaryIndex ?? '?';
    const summary = monitors
      .map((m, i) => {
        const scale = global.display?.get_monitor_scale?.(i) ?? '?';
        return `${i}:${m.x},${m.y},${m.width}x${m.height}@${scale}`;
      })
      .join(' ');
    logger.log(true, `[enable] monitors primary=${primaryIdx} ${summary}`);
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
          this._removeEffects(actor, {
            skipMetaUnminimize: true,
            reason: 'disable',
          });
        } catch (err) {
          logger.error(
            this.ENABLE_LOGGING,
            '[disable] Actor cleanup failed',
            err
          );
        }
      });

      if (this._activeEffects) {
        for (const effect of this._activeEffects) {
          try {
            effect._skipMetaUnminimize = true;
            effect.destroy('disable');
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
    return patchWindowManagerHooks(Main.wm, () => this.ENABLE_LOGGING);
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
        transitionKind: 'minimize',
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
          transitionKind: 'unminimize',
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
        if (this.ENABLE_LOGGING) {
          const hasMin = Boolean(actor?.get_effect?.(MINIMIZE_EFFECT_NAME));
          const hasUnmin = Boolean(actor?.get_effect?.(UNMINIMIZE_EFFECT_NAME));
          logger.log(
            true,
            `[signal] kill-window-effects win=${formatWindowTag(actor)} min=${hasMin} unmin=${hasUnmin} fx=[${formatActorEffects(actor)}]`
          );
        }
        this._removeEffects(actor, {
          skipMetaUnminimize: true,
          reason: 'kill-window-effects',
        });
      }
    );

    // Abort non-sticky effects on workspace switch so overlays do not bleed across workspaces
    try {
      this._switchWorkspaceId = global.window_manager.connect(
        'switch-workspace',
        (_wm, from, to, direction) => {
          this._onSwitchWorkspace(from, to, direction);
        }
      );
    } catch {
      this._switchWorkspaceId = null;
    }

    try {
      this._sizeChangeId = global.window_manager.connect(
        'size-change',
        (_wm, actor, whichChange) => {
          if (this.ENABLE_LOGGING) {
            const hasMin = Boolean(actor?.get_effect?.(MINIMIZE_EFFECT_NAME));
            const hasUnmin = Boolean(
              actor?.get_effect?.(UNMINIMIZE_EFFECT_NAME)
            );
            logger.log(
              true,
              `[signal] size-change win=${formatWindowTag(actor)} change=${whichChange} min=${hasMin} unmin=${hasUnmin}`
            );
          }
        }
      );
    } catch {
      this._sizeChangeId = null;
    }
  }

  /**
   * Logs window, hook, and workspace state at the start of a transition.
   *
   * @param {number} traceId - Monotonic transition trace ID.
   * @param {string} transitionKind - Transition name (`'minimize'` or `'unminimize'`).
   * @param {Meta.WindowActor} actor - Compositor window actor undergoing transition.
   */
  _logTransitionStart(traceId, transitionKind, actor) {
    const mw = actor.meta_window;
    const activeWsIdx =
      global.workspace_manager?.get_active_workspace?.()?.index?.() ?? '?';
    const winWsIdx = mw?.get_workspace?.()?.index?.() ?? '?';
    const monIdx = mw?.get_monitor?.() ?? '?';
    const isMax = mw?.is_maximized?.() ?? '?';
    const clientType = mw?.get_client_type?.() ?? '?';
    const showing = mw?.showing_on_its_workspace?.() ?? '?';
    const shouldOk =
      Main.wm?._shouldAnimateActor === Main.wm?._magicLampShouldAnimateWrapper;
    const hookMethod =
      transitionKind === 'unminimize'
        ? 'completed_unminimize'
        : 'completed_minimize';
    const noopOk = Boolean(Main.wm?._shellwm?.[hookMethod]?._isMagicLampNoop);
    logger.log(
      true,
      `[tx#${traceId}] ${transitionKind} win=${formatWindowTag(actor)} mon=${monIdx} ws=${activeWsIdx}/${winWsIdx} max=${isMax} show=${showing} cli=${clientType} active=${this._activeEffects?.size ?? 0} hooks=${shouldOk}/${noopOk}`
    );
    logger.log(
      true,
      `[tx#${traceId}] pre-attach vis=${actor.visible} min=${Boolean(mw?.minimized)} wsSw=${Boolean(Main.wm?._switchInProgress)} wsAnim=${Boolean(Main.wm?._workspaceAnimation?._switchData)} fx=[${formatActorEffects(actor)}]`
    );
  }

  /**
   * Logs workspace switch signals and aborts active non-sticky Magic Lamp effects
   * when leaving the current workspace so overlays never bleed over the transition.
   *
   * @param {number} from - Source workspace index.
   * @param {number} to - Destination workspace index.
   * @param {number} direction - Motion direction enum value.
   */
  _onSwitchWorkspace(from, to, direction) {
    if (this.ENABLE_LOGGING) {
      logger.log(
        true,
        `[signal] switch-workspace from=${from} to=${to} dir=${direction} activeFx=${this._activeEffects?.size ?? 0}`
      );
    }
    if (from === to || !this._activeEffects?.size) return;

    for (const effect of [...this._activeEffects]) {
      const actor = effect.get_actor?.();
      if (actor?.meta_window?.is_on_all_workspaces?.()) continue;
      try {
        effect._skipMetaUnminimize = true;
        effect.destroy('workspace-switch');
      } catch (err) {
        logger.error(
          this.ENABLE_LOGGING,
          '[switch-workspace] Effect abort failed',
          err
        );
      }
    }
  }

  /**
   * Checks whether GNOME Shell's accessibility `reduced-motion` preference is set to `REDUCE`.
   *
   * @param {object | null | undefined} stSettings - `St.Settings.get()` instance.
   * @returns {boolean} True when reduced motion is explicitly enabled.
   */
  _isReducedMotionEnabled(stSettings) {
    const reduceValue = St.ReducedMotion?.REDUCE;
    if (reduceValue === undefined) return false;
    const settingValue =
      stSettings?.reduced_motion ?? stSettings?.reducedMotion;
    return settingValue === reduceValue;
  }

  /**
   * Checks whether `actor` exposes a backing texture (when `get_texture` is available)
   * and finite positive allocation dimensions (`width > 0 && height > 0`).
   *
   * @param {Meta.WindowActor} actor - Target window actor.
   * @returns {{ hasTexture: boolean, hasValidSize: boolean }} Renderability flags.
   */
  _getActorRenderability(actor) {
    const hasTexture =
      typeof actor.get_texture === 'function'
        ? Boolean(actor.get_texture())
        : true;
    let hasValidSize = true;
    if (typeof actor.get_size === 'function') {
      const size = actor.get_size();
      hasValidSize =
        Array.isArray(size) &&
        Number.isFinite(size[0]) &&
        Number.isFinite(size[1]) &&
        size[0] > 0 &&
        size[1] > 0;
    }
    return { hasTexture, hasValidSize };
  }

  /**
   * Evaluates all transition suppression gates for `actor`.
   *
   * @param {Meta.WindowActor} actor - Target window actor.
   * @returns {object} Evaluated flags and overall `suppressed` boolean.
   */
  _evaluateSuppressionFlags(actor) {
    const onActiveWs = isActorOnActiveWorkspace(
      actor,
      global.workspace_manager
    );
    const stSettings = St.Settings?.get?.();
    const animationsEnabled = stSettings?.enable_animations ?? true;
    const reducedMotion = this._isReducedMotionEnabled(stSettings);
    const overviewVisible = Boolean(Main.overview?.visible);
    const privModal = isPrivilegedModalActive(Main, Shell.ActionMode);
    const overCap = (this._activeEffects?.size ?? 0) >= MAX_CONCURRENT_EFFECTS;
    const { hasTexture, hasValidSize } = this._getActorRenderability(actor);
    const suppressed =
      overviewVisible ||
      privModal ||
      !animationsEnabled ||
      reducedMotion ||
      !onActiveWs ||
      overCap ||
      !hasTexture ||
      !hasValidSize;

    return {
      suppressed,
      overviewVisible,
      privModal,
      animationsEnabled,
      reducedMotion,
      onActiveWs,
      overCap,
      hasTexture,
      hasValidSize,
    };
  }

  /**
   * Logs why a window transition was suppressed when diagnostic logging is active.
   *
   * @param {boolean} loggingEnabled - Whether logging is enabled.
   * @param {number | null} traceId - Monotonic transition trace ID.
   * @param {object} flags - Evaluated suppression gate flags.
   */
  _logTransitionSuppressed(loggingEnabled, traceId, flags) {
    if (!loggingEnabled) return;
    logger.log(
      true,
      `[tx#${traceId}] suppressed ov=${flags.overviewVisible} pMod=${flags.privModal}(${Main.modalCount ?? 0}/${Main.actionMode ?? '?'}) anim=${flags.animationsEnabled} rm=${flags.reducedMotion} onWs=${flags.onActiveWs} cap=${flags.overCap} tex=${flags.hasTexture} sz=${flags.hasValidSize}`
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
   * @param {string} [options.transitionKind='transition'] - Human-readable transition label for logs.
   * @param {string} options.effectName - Unique Clutter effect slot name on `actor`.
   * @param {typeof import('./src/abstract/common.js').AbstractCommonMagicLampEffect} options.EffectClass - Concrete effect subclass.
   * @param {(wm: object, actor: Meta.WindowActor) => void} options.completeFallback - Direct `Shell.WM` completion callback.
   * @param {boolean} options.skipMetaUnminimize - Suppresses `meta_window.unminimize()` when canceling an in-flight unminimize.
   * @param {boolean} options.showBeforeEffect - Whether to ensure `actor.show()` before starting deformation.
   */
  _handleWindowTransition(
    actor,
    {
      transitionKind = 'transition',
      effectName,
      EffectClass,
      completeFallback,
      skipMetaUnminimize,
      showBeforeEffect,
    }
  ) {
    if (!actor) return;

    const loggingEnabled = this.ENABLE_LOGGING;
    let traceId = null;
    if (loggingEnabled) {
      this._traceSeq = (this._traceSeq ?? 0) + 1;
      traceId = this._traceSeq;
      this._logTransitionStart(traceId, transitionKind, actor);
    }

    this._removeEffects(actor, {
      skipMetaUnminimize,
      reason: `replace-by-${transitionKind}`,
    });

    const flags = this._evaluateSuppressionFlags(actor);
    if (flags.suppressed) {
      this._logTransitionSuppressed(loggingEnabled, traceId, flags);
      if (showBeforeEffect && flags.onActiveWs) actor.show?.();
      completeFallback(Main.wm, actor, loggingEnabled, traceId);
      return;
    }

    if (showBeforeEffect) actor.show?.();

    let effect = null;
    try {
      effect = new EffectClass({
        settingsData: this.settingsData,
        traceId,
        getIcon: () => this._getIcon(actor, traceId),
        onDestroy: (destroyedEffect) => {
          this._activeEffects?.delete(destroyedEffect);
        },
      });
      this._activeEffects?.add(effect);
      actor.add_effect_with_name(effectName, effect);
    } catch (err) {
      if (effect) {
        this._activeEffects?.delete(effect);
        effect.destroy?.('attach-error');
      }
      logger.error(this.ENABLE_LOGGING, `Failed to attach ${effectName}`, err);
      if (!effect?._completed) {
        completeFallback(Main.wm, actor, this.ENABLE_LOGGING, traceId);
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

    if (this._switchWorkspaceId) {
      global.window_manager?.disconnect?.(this._switchWorkspaceId);
      this._switchWorkspaceId = null;
    }

    if (this._sizeChangeId) {
      global.window_manager?.disconnect?.(this._sizeChangeId);
      this._sizeChangeId = null;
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
   * @param {number | null} [traceId=null] - Optional transition trace identifier.
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  _getIcon(actor, traceId = null) {
    const prefix = traceId ? `[tx#${traceId}] ` : '';
    if (!actor?.meta_window) {
      logger.log(
        this.ENABLE_LOGGING,
        `${prefix}[getIcon] Resolved default immediately, no meta window available`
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
          `${prefix}[getIcon] "${windowLabel}" Resolved via window manager icon geometry: ${icon.x},${icon.y},${icon.width}x${icon.height}`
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
          `${prefix}[getIcon] "${windowLabel}" Resolved via live dash: ${dashIcon.x},${dashIcon.y},${dashIcon.width}x${dashIcon.height}`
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
          `${prefix}[getIcon] "${windowLabel}" Falling back to non-monitor default`
        );
      }
      return { x: 0, y: 0, width: 0, height: 0 };
    }

    const fallback = {
      x: monitor.x + monitor.width / 2,
      y: monitor.y + monitor.height,
      width: 0,
      height: 0,
    };
    if (loggingEnabled) {
      logger.log(
        true,
        `${prefix}[getIcon] "${windowLabel}" Falling back to monitor bottom-center: ${fallback.x},${fallback.y} mon=${monitor.x},${monitor.y},${monitor.width}x${monitor.height}`
      );
    }
    return fallback;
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
   * @param {string} [options.reason='remove'] - Teardown reason label for diagnostic logging.
   */
  _removeEffects(
    actor,
    { skipMetaUnminimize = false, reason = 'remove' } = {}
  ) {
    if (!actor) return;

    const minimizeEffect = actor.get_effect(MINIMIZE_EFFECT_NAME);
    const unminimizeEffect = actor.get_effect(UNMINIMIZE_EFFECT_NAME);
    if (this.ENABLE_LOGGING && (minimizeEffect || unminimizeEffect)) {
      logger.log(
        true,
        `[removeEffects] win=${formatWindowTag(actor)} reason=${reason} min=${Boolean(minimizeEffect)} unmin=${Boolean(unminimizeEffect)} skipUnmin=${skipMetaUnminimize}`
      );
    }

    if (minimizeEffect) minimizeEffect.destroy(reason);

    if (unminimizeEffect) {
      if (skipMetaUnminimize) unminimizeEffect._skipMetaUnminimize = true;
      unminimizeEffect.destroy(reason);
    }
  }
}
