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
import GObject from 'gi://GObject';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { AbstractCommonMagicLampEffect } from '../abstract/common.js';
import { easeOutCubic } from '../utils/common.js';
import { formatWindowTag, logger } from '../utils/logger.js';
import { completeWindowManagerUnminimize } from '../utils/shellCompat.js';

/**
 * MagicLampUnminimizeEffect
 * Applies a lamp-like deformation when a window is unminimized.
 */
export class MagicLampUnminimizeEffect extends AbstractCommonMagicLampEffect {
  static {
    GObject.registerClass(
      { GTypeName: 'GnomeMagicLamp_UnminimizeEffect' },
      this
    );
  }

  /**
   * Initializes the unminimize effect.
   *
   * @param {Object} [params={}] - Parameters for initialization.
   */
  _init(params = {}) {
    super._init(params);

    this.k = 1;
    this.j = 1;
    this.isMinimizeEffect = false;
    this._skipMetaUnminimize = false;
  }

  /**
   * Called when the effect animation completes.
   * Restores original GNOME Shell behavior.
   *
   * @param {Clutter.Actor} actor - The affected actor.
   */
  destroy_actor(actor) {
    if (
      !this._skipMetaUnminimize &&
      actor?.meta_window &&
      Boolean(actor.meta_window.minimized)
    ) {
      if (this.ENABLE_LOGGING) {
        logger.log(
          true,
          `${this._logPrefix()}destroy_actor calling meta_window.unminimize() win=${formatWindowTag(actor)}`
        );
      }
      actor.meta_window.unminimize();
    }

    completeWindowManagerUnminimize(
      Main.wm,
      actor,
      this.ENABLE_LOGGING,
      this._traceId
    );
  }

  /**
   * Applies normalized timeline progress and split threshold to compute
   * unminimize deformation parameters `k` (taper) and `j` (expand).
   *
   * @param {number} p - Normalized timeline progress in [0, 1].
   * @param {number} split - Phase split threshold in (0, 1).
   */
  _applyProgress(p, split) {
    const splitPoint = 1 - split;

    this.k =
      1 -
      (p > splitPoint
        ? easeOutCubic((p - splitPoint) / (1 - splitPoint), this.EASE_OUT)
        : 0);

    this.j =
      1 - (p <= splitPoint ? easeOutCubic(p / splitPoint, this.EASE_OUT) : 1);
  }
}
