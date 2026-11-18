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

/**
 * Applies a cubic ease-out curve to a normalized progress value `t` in [0, 1].
 * Clamps non-finite or out-of-range inputs to [0, 1] to prevent deformation overshoot or NaN propagation.
 *
 * @param {number} t - Normalized progress value between 0 and 1.
 * @param {boolean} isEnabled - Whether cubic ease-out is enabled; when false, returns clamped linear progress.
 * @returns {number} Eased progress value in [0, 1].
 */
export function easeOutCubic(t, isEnabled) {
  if (!Number.isFinite(t)) return 0;
  const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
  if (!isEnabled) return clamped;
  const inv = 1 - clamped;
  return 1 - inv * inv * inv;
}
