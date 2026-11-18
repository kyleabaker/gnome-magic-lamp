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

import GObject from 'gi://GObject';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { AbstractCommonMagicLampEffect } from '../abstract/common.js';
import { easeOutCubic } from '../utils/common.js';

/**
 * MagicLampUnminimizeEffect
 * Applies a lamp-like deformation when a window is unminimized.
 */
export class MagicLampUnminimizeEffect extends AbstractCommonMagicLampEffect {
  static {
    GObject.registerClass(this);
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
  }

  /**
   * Called when the effect animation completes.
   * Restores original GNOME Shell behavior.
   *
   * @param {Clutter.Actor} actor - The affected actor.
   */
  destroy_actor(actor) {
    if (actor?.meta_window && Boolean(actor.meta_window.minimized)) {
      actor.meta_window.unminimize();
    }

    if (Main.wm?._shellwm?.original_completed_unminimize) {
      Main.wm._shellwm.original_completed_unminimize(actor);
    } else if (Main.wm?._shellwm?.completed_unminimize) {
      Main.wm._shellwm.completed_unminimize(actor);
    }
  }

  /**
   * Updates the deformation parameters `k` and `j` for the given normalized progress.
   *
   * @param {number} progress - Normalized timeline progress in [0, 1].
   */
  update_progress(progress) {
    const split = this.split > 0 && this.split < 1 ? this.split : 0.3;
    const splitPoint = 1 - split;

    this.k =
      1 -
      (progress > splitPoint
        ? easeOutCubic(
            (progress - splitPoint) / (1 - splitPoint),
            this.EASE_OUT
          )
        : 0);

    this.j =
      1 -
      (progress <= splitPoint
        ? easeOutCubic(progress / splitPoint, this.EASE_OUT)
        : 1);
  }
}
