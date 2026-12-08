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
import { completeWindowManagerMinimize } from '../utils/shellCompat.js';

/**
 * MagicLampMinimizeEffect
 * Handles the deformation effect when minimizing a window.
 */
export class MagicLampMinimizeEffect extends AbstractCommonMagicLampEffect {
  static {
    GObject.registerClass({ GTypeName: 'GnomeMagicLamp_MinimizeEffect' }, this);
  }

  /**
   * Initializes the minimize effect.
   *
   * @param {Object} [params={}] - Optional parameters.
   */
  _init(params = {}) {
    super._init(params);

    this.k = 0;
    this.j = 0;
    this.isMinimizeEffect = true;
  }

  /**
   * Called when the effect animation completes.
   * Restores original GNOME Shell behavior for minimize.
   *
   * @param {Clutter.Actor} actor - The affected actor.
   */
  destroy_actor(actor) {
    completeWindowManagerMinimize(
      Main.wm,
      actor,
      this.ENABLE_LOGGING,
      this._traceId
    );
  }

  /**
   * Applies normalized timeline progress and split threshold to compute
   * minimize deformation parameters `k` (taper) and `j` (collapse).
   *
   * @param {number} p - Normalized timeline progress in [0, 1].
   * @param {number} split - Phase split threshold in (0, 1).
   */
  _applyProgress(p, split) {
    this.k = p <= split ? easeOutCubic(p / split, this.EASE_OUT) : 1;

    this.j =
      p > split ? easeOutCubic((p - split) / (1 - split), this.EASE_OUT) : 0;
  }
}
