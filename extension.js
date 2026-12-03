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
  patchWindowManagerHooks,
  restoreWindowManagerHooks,
} from './src/utils/shellCompat.js';

const MINIMIZE_EFFECT_NAME = 'minimize-magic-lamp-effect';
const UNMINIMIZE_EFFECT_NAME = 'unminimize-magic-lamp-effect';
const MAX_CONCURRENT_EFFECTS = 6;

/**
 * https://github.com/GNOME/gnome-shell/blob/master/js/ui/windowManager.js
 */
export default class GnomeMagicLampExtension extends Extension {
  get ENABLE_LOGGING() {
    return Boolean(this.settingsData?.ENABLE_LOGGING?.get?.());
  }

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

  _patchWindowManager() {
    return patchWindowManagerHooks(Main.wm, this.ENABLE_LOGGING);
  }

  _restoreWindowManager() {
    restoreWindowManagerHooks(Main.wm);
  }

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
      (Main.modalCount ?? 0) > 0 ||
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

    // Try live dash lookup first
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

    // Fall back to native window manager icon geometry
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

    // Try calculating positions based on monitor
    const monitorIndex = actor.meta_window.get_monitor?.() ?? 0;
    const monitor =
      Main.layoutManager?.monitors?.[monitorIndex] ||
      Main.layoutManager?.primaryMonitor ||
      Main.layoutManager?.monitors?.[0];
    if (!monitor) {
      if (loggingEnabled) {
        logger.log(
          true,
          `[getIcon] "${windowLabel}" Falling back to non-monitor default`
        );
      }
      return { x: 0, y: 0, width: 0, height: 0 };
    }

    // Safe monitor bottom-center fallback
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

  _findDashIconForActor(actor) {
    return findDashIconForWindow(
      Main.overview,
      Shell.WindowTracker.get_default?.(),
      actor?.meta_window,
      this.ENABLE_LOGGING
    );
  }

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
