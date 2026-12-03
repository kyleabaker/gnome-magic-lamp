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
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
  DEFAULT_SETTINGS,
  EFFECT_OPTIONS,
  SETTING_RANGES,
} from '../settings/data.js';
import { logger } from '../utils/logger.js';

/**
 * Clamp and sanitize a numeric setting value.
 *
 * @param {number} value - Raw setting value.
 * @param {number} min - Minimum allowed value.
 * @param {number} max - Maximum allowed value.
 * @param {number} fallback - Default fallback if non-finite.
 * @param {boolean} [round=false] - Whether to round to the nearest integer.
 * @returns {number} Sanitized number within [min, max].
 */
function sanitizeNumber(value, min, max, fallback, round = false) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  const clamped = Math.max(min, Math.min(max, num));
  return round ? Math.round(clamped) : clamped;
}

/**
 * Coerce a numeric coordinate or dimension to a finite number, optionally clamped at a lower bound.
 *
 * @param {*} value - Raw numeric value.
 * @param {number} [min=-Infinity] - Minimum allowed value.
 * @returns {number} Finite number or 0 if non-finite.
 */
function toFiniteNumber(value, min = -Infinity) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return num < min ? min : num;
}

/**
 * Prevent division by zero or near-zero floating-point residuals in vertex deformation.
 *
 * @param {number} value - Denominator candidate.
 * @returns {number} Safe non-zero denominator.
 */
function safeDenom(value) {
  return Math.abs(value) >= 1e-4 ? value : 1;
}

/**
 * AbstractCommonMagicLampEffect
 * Abstract base class for implementing a Magic Lamp animation effect.
 */
export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
  static {
    GObject.registerClass(this);
  }

  _init(params = {}) {
    super._init();

    this.settingsData = params.settingsData;
    this._onDestroy =
      typeof params.onDestroy === 'function' ? params.onDestroy : null;
    const rawIcon =
      typeof params.getIcon === 'function' ? params.getIcon() : params.icon;
    this.icon = rawIcon
      ? {
          x: toFiniteNumber(rawIcon.x),
          y: toFiniteNumber(rawIcon.y),
          width: toFiniteNumber(rawIcon.width, 0),
          height: toFiniteNumber(rawIcon.height, 0),
        }
      : this._createRect();

    this.monitor = this._createRect();
    this.iconMonitor = this._createRect();
    this.window = this._createRect();
    this.isMinimizeEffect = false;
    this.progress = 0;
    this.k = 0;
    this.j = 0;
    this.split = 0.3;
    this.newFrameEvent = null;
    this.completedEvent = null;
    this.timerId = null;
    this.iconPosition = null;
    this.toTheBorder = true;
    this._deformSide = null;
    this._originalParent = null;
    this._isDestroying = false;
    this._isDetaching = false;
    this._completed = false;
    this._actorDestroyed = false;
    this._actorDestroyId = null;

    this.EPSILON = 40;

    const rawEffect = this.settingsData?.EFFECT?.get?.();
    this.EFFECT = EFFECT_OPTIONS.includes(rawEffect)
      ? rawEffect
      : DEFAULT_SETTINGS.EFFECT;

    this.DURATION = sanitizeNumber(
      this.settingsData?.DURATION?.get?.(),
      SETTING_RANGES.DURATION.min,
      SETTING_RANGES.DURATION.max,
      DEFAULT_SETTINGS.DURATION
    );
    this.EASE_OUT = Boolean(
      this.settingsData?.EASE_OUT?.get?.() ?? DEFAULT_SETTINGS.EASE_OUT
    );
    this.X_TILES = sanitizeNumber(
      this.settingsData?.X_TILES?.get?.(),
      SETTING_RANGES.X_TILES.min,
      SETTING_RANGES.X_TILES.max,
      DEFAULT_SETTINGS.X_TILES,
      true
    );
    this.Y_TILES = sanitizeNumber(
      this.settingsData?.Y_TILES?.get?.(),
      SETTING_RANGES.Y_TILES.min,
      SETTING_RANGES.Y_TILES.max,
      DEFAULT_SETTINGS.Y_TILES,
      true
    );
    this.ENABLE_LOGGING = Boolean(
      this.settingsData?.ENABLE_LOGGING?.get?.() ??
      DEFAULT_SETTINGS.ENABLE_LOGGING
    );

    this.initialized = false;
  }

  _createRect() {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  vfunc_set_actor(actor) {
    if (!actor) {
      this._isDetaching = true;
      this.destroy();
      super.vfunc_set_actor(actor);
      return;
    }

    super.vfunc_set_actor(actor);

    if (this.initialized || this._isDestroying) return;
    this.initialized = true;

    const monitorIndex = actor?.meta_window?.get_monitor?.() ?? 0;
    this.monitor =
      Main.layoutManager?.monitors?.[monitorIndex] ||
      Main.layoutManager?.primaryMonitor ||
      Main.layoutManager?.monitors?.[0] ||
      this._createRect();

    // Read geometry BEFORE re-parenting
    const [rawW, rawH] = actor.get_size?.() ?? [0, 0];
    this.window.x = toFiniteNumber(actor.get_x?.()) - this.monitor.x;
    this.window.y = toFiniteNumber(actor.get_y?.()) - this.monitor.y;
    this.window.width = toFiniteNumber(rawW, 0);
    this.window.height = toFiniteNumber(rawH, 0);

    this._initializeIconPosition();
    this.set_n_tiles(this.X_TILES, this.Y_TILES);

    // Re-parent to Main.uiGroup below modalDialogGroup to avoid obscuring system modals
    this._originalParent = actor.get_parent();
    if (
      this._originalParent &&
      Main.uiGroup &&
      this._originalParent !== Main.uiGroup
    ) {
      this._originalParent.remove_child(actor);
      if (
        Main.modalDialogGroup?.get_parent?.() === Main.uiGroup &&
        typeof Main.uiGroup.insert_child_below === 'function'
      ) {
        Main.uiGroup.insert_child_below(actor, Main.modalDialogGroup);
      } else {
        Main.uiGroup.add_child(actor);
      }
    }

    // Scale factor helps avoid crazy-fast durations for small windows and slow for big ones for a more consistent perception.
    const windowArea = Math.max(0, this.window.width * this.window.height);
    const monitorArea = this.monitor.width * this.monitor.height;
    const areaRatio = monitorArea > 0 ? windowArea / monitorArea : 1;
    const scaleFactor = Math.max(0.75, Math.min(1.5, areaRatio));
    const duration = Math.max(1, Math.round(this.DURATION * scaleFactor));

    this.timerId = new Clutter.Timeline({
      actor,
      duration,
    });
    this.newFrameEvent = this.timerId.connect(
      'new-frame',
      this.on_tick_elapsed.bind(this)
    );
    this.completedEvent = this.timerId.connect(
      'completed',
      this.destroy.bind(this)
    );
    this.timerId.start();

    // Safely abort/destroy animation if monitor layout changes or actor is destroyed mid-flight
    this._monitorsChangedId =
      Main.layoutManager?.connect?.('monitors-changed', () => this.destroy()) ??
      null;
    this._actorDestroyId =
      actor.connect?.('destroy', () => {
        this._actorDestroyed = true;
        this._skipMetaUnminimize = true;
        this.destroy();
      }) ?? null;

    logger.log(this.ENABLE_LOGGING, 'Extension initialized.');
  }

  _initializeIconPosition() {
    const hasExplicitIcon = this.icon.width > 0 || this.icon.height > 0;
    if (!hasExplicitIcon) {
      this.icon.x = this.monitor.x + this.monitor.width / 2;
      this.icon.y = this.monitor.y + this.monitor.height;
      this.iconMonitor = this.monitor;
    } else {
      const iconCenterX = this.icon.x + this.icon.width / 2;
      const iconCenterY = this.icon.y + this.icon.height / 2;
      const monitors = Main.layoutManager?.monitors || [];

      for (const monitor of monitors) {
        if (
          iconCenterX >= monitor.x &&
          iconCenterX < monitor.x + monitor.width &&
          iconCenterY >= monitor.y &&
          iconCenterY < monitor.y + monitor.height
        ) {
          this.iconMonitor = monitor;
          break;
        }
      }

      if (this.iconMonitor.width === 0 && this.iconMonitor.height === 0) {
        for (const monitor of monitors) {
          if (
            this.icon.x >= monitor.x &&
            this.icon.x <= monitor.x + monitor.width &&
            this.icon.y >= monitor.y &&
            this.icon.y <= monitor.y + monitor.height
          ) {
            this.iconMonitor = monitor;
            break;
          }
        }
      }

      if (this.iconMonitor.width === 0 && this.iconMonitor.height === 0) {
        this.iconMonitor = this.monitor;
      }
    }

    [this.icon.x, this.icon.y] = [
      this.icon.x - this.monitor.x,
      this.icon.y - this.monitor.y,
    ];

    this._determineIconSide();
  }

  _determineIconSide() {
    const { width, height } = this.iconMonitor;
    const iconRelX = this.icon.x + this.monitor.x - this.iconMonitor.x;
    const iconRelY = this.icon.y + this.monitor.y - this.iconMonitor.y;

    if (iconRelY + this.icon.height >= height - this.EPSILON) {
      this.iconPosition = St.Side.BOTTOM;
    } else if (iconRelX <= this.EPSILON) {
      this.iconPosition = St.Side.LEFT;
    } else if (iconRelX + this.icon.width >= width - this.EPSILON) {
      this.iconPosition = St.Side.RIGHT;
    } else {
      this.iconPosition = St.Side.TOP;
    }

    // Auto RTL fallback override (when icon is ambiguous and dock is on right in RTL)
    if (
      this.iconPosition === St.Side.TOP &&
      global.display?.get_current_layout_direction?.() ===
        Clutter.TextDirection.RTL &&
      iconRelX > width / 2 // Heuristic: icon is on the right side
    ) {
      this.iconPosition = St.Side.RIGHT;
    }

    // Snap icon coordinate to the resolved border after final side selection
    if (this.toTheBorder) {
      switch (this.iconPosition) {
        case St.Side.BOTTOM:
          this.icon.y =
            this.iconMonitor.y + this.iconMonitor.height - this.monitor.y;
          this.icon.height = 0;
          break;
        case St.Side.LEFT:
          this.icon.x = this.iconMonitor.x - this.monitor.x;
          this.icon.width = 0;
          break;
        case St.Side.RIGHT:
          this.icon.x =
            this.iconMonitor.x + this.iconMonitor.width - this.monitor.x;
          this.icon.width = 0;
          break;
        case St.Side.TOP:
          this.icon.y = this.iconMonitor.y - this.monitor.y;
          this.icon.height = 0;
          break;
      }
    }

    // Cache the appropriate deformation function pointer to eliminate per-vertex branching
    switch (this.iconPosition) {
      case St.Side.LEFT:
        this._deformSide = this._deformLeft;
        break;
      case St.Side.TOP:
        this._deformSide = this._deformTop;
        break;
      case St.Side.RIGHT:
        this._deformSide = this._deformRight;
        break;
      case St.Side.BOTTOM:
        this._deformSide = this._deformBottom;
        break;
      default:
        this._deformSide = null;
        break;
    }
  }

  destroy() {
    if (this._isDestroying) return;
    this._isDestroying = true;
    this._onDestroy?.(this);
    this._onDestroy = null;

    if (this._monitorsChangedId) {
      Main.layoutManager?.disconnect?.(this._monitorsChangedId);
      this._monitorsChangedId = null;
    }

    if (this.timerId) {
      this.timerId.stop(); // Ensure timeline halts immediately
      const timer = this.timerId;
      this.timerId = null;

      if (this.newFrameEvent) {
        timer.disconnect(this.newFrameEvent);
        this.newFrameEvent = null;
      }
      if (this.completedEvent) {
        timer.disconnect(this.completedEvent);
        this.completedEvent = null;
      }
    }

    const actor = this.get_actor();
    if (actor) {
      if (this._actorDestroyId) {
        if (!this._actorDestroyed) actor.disconnect?.(this._actorDestroyId);
        this._actorDestroyId = null;
      }

      // Restore original parent safely before removing the effect
      if (
        !this._actorDestroyed &&
        this._originalParent &&
        this._originalParent !== Main.uiGroup
      ) {
        if (
          actor.get_parent() === Main.uiGroup &&
          typeof this._originalParent.add_child === 'function'
        ) {
          try {
            Main.uiGroup.remove_child(actor);
            this._originalParent.add_child(actor);
          } catch (e) {
            if (!actor.get_parent?.()) {
              global.window_group?.add_child?.(actor);
            }
            logger.warn(
              this.ENABLE_LOGGING,
              `[destroy] Failed to restore original parent: ${e?.message ?? e}`
            );
          }
        }
        this._originalParent = null;
      } else if (this._actorDestroyed) {
        this._originalParent = null;
      }

      if (!this._isDetaching) {
        actor.remove_effect(this);
      }
      if (!this._completed) {
        this._completed = true;
        this.destroy_actor(actor);
      }
    }

    this.settingsData = null;
    this.monitor = null;
    this.iconMonitor = null;
    this._deformSide = null;
  }

  // eslint-disable-next-line no-unused-vars
  destroy_actor(_actor) {} // NOSONAR

  // eslint-disable-next-line no-unused-vars
  update_progress(_progress) {} // NOSONAR

  /**
   * Called on each frame of the animation timeline.
   * Updates the deformation parameters and triggers redraw.
   *
   * @param {Clutter.Timeline} timer - Timeline instance.
   * @param {number} _msecs - Milliseconds elapsed.
   */
  // eslint-disable-next-line no-unused-vars
  on_tick_elapsed(timer, _msecs) {
    if (Main.overview?.visible || (Main.modalCount ?? 0) > 0) {
      this.destroy();
      return;
    }

    this.progress = timer.get_progress();
    this.update_progress(this.progress);

    const currentActor = this.get_actor?.() ?? this.actor;
    currentActor?.get_parent?.()?.queue_redraw?.();
    this.invalidate();
  }

  /**
   * Disables default paint volume modification to avoid culling issues.
   *
   * @param {Clutter.PaintVolume} _pv - Paint volume.
   * @returns {boolean} Always returns false.
   */
  // eslint-disable-next-line no-unused-vars
  vfunc_modify_paint_volume(_pv) {
    return false;
  }

  vfunc_deform_vertex(w, h, v) {
    if (
      !this.initialized ||
      this._isDestroying ||
      !this._deformSide ||
      !v ||
      !Number.isFinite(v.tx) ||
      !Number.isFinite(v.ty) ||
      !Number.isFinite(w) ||
      !Number.isFinite(h) ||
      !Number.isFinite(this.window.width) ||
      !Number.isFinite(this.window.height) ||
      this.window.width <= 0 ||
      this.window.height <= 0
    ) {
      return;
    }

    this._deformSide(v, w / this.window.width, h / this.window.height);
  }

  _deformLeft(v, propX, propY) {
    const borderOffsetX = this.iconMonitor.x - this.monitor.x;
    const windowRelX = this.window.x - borderOffsetX;
    const width = safeDenom(
      this.window.width - this.icon.width + windowRelX * this.k
    );
    const x = (width - this.j * width) * v.tx;
    const y =
      (v.ty * this.window.height * (x + (width - x) * (1 - this.k))) / width +
      (v.ty * this.icon.height * (width - x) * this.k) / width;

    const offsetX = this.icon.width - windowRelX * this.k;
    const offsetY =
      (this.icon.y - this.window.y) * ((width - x) / width) * this.k;
    const effectY =
      this.EFFECT === 'sine'
        ? ((Math.sin((x / width) * Math.PI * 4) * this.window.height) / 14) *
          this.k
        : ((Math.sin((0.5 - (width - x) / width) * 2 * Math.PI) *
            (this.window.y +
              this.window.height * v.ty -
              (this.icon.y + this.icon.height * v.ty))) /
            7) *
          this.k;

    v.x = (x + offsetX) * propX;
    v.y = (y + offsetY + effectY) * propY;
  }

  _deformTop(v, propX, propY) {
    const borderOffsetY = this.iconMonitor.y - this.monitor.y;
    const windowRelY = this.window.y - borderOffsetY;
    const height = safeDenom(
      this.window.height - this.icon.height + windowRelY * this.k
    );
    const y = (height - this.j * height) * v.ty;
    const x =
      (v.tx * this.window.width * (y + (height - y) * (1 - this.k))) / height +
      (v.tx * this.icon.width * (height - y) * this.k) / height;

    const offsetX =
      (this.icon.x - this.window.x) * ((height - y) / height) * this.k;
    const offsetY = this.icon.height - windowRelY * this.k;
    const effectX =
      this.EFFECT === 'sine'
        ? ((Math.sin((y / height) * Math.PI * 4) * this.window.width) / 14) *
          this.k
        : ((Math.sin((0.5 - (height - y) / height) * 2 * Math.PI) *
            (this.window.x +
              this.window.width * v.tx -
              (this.icon.x + this.icon.width * v.tx))) /
            7) *
          this.k;

    v.x = (x + offsetX + effectX) * propX;
    v.y = (y + offsetY) * propY;
  }

  _deformRight(v, propX, propY) {
    const rightBorderX =
      this.iconMonitor.x + this.iconMonitor.width - this.monitor.x;
    const expandWidth =
      rightBorderX - this.icon.width - this.window.x - this.window.width;
    const fullWidth = safeDenom(
      rightBorderX -
        this.icon.width -
        this.window.x -
        expandWidth * (1 - this.k)
    );
    const width = fullWidth - this.j * fullWidth;

    const x = v.tx * width;
    const y =
      v.ty * this.icon.height +
      v.ty *
        (this.window.height - this.icon.height) *
        (1 - this.j) *
        (1 - v.tx) +
      v.ty * (this.window.height - this.icon.height) * (1 - this.k) * v.tx;

    const offsetX =
      rightBorderX -
      this.icon.width -
      this.window.x -
      width -
      expandWidth * (1 - this.k);
    const offsetY =
      (this.icon.y - this.window.y) * (x / fullWidth) * this.k +
      (this.icon.y - this.window.y) * this.j;
    const effectY =
      this.EFFECT === 'sine'
        ? ((Math.sin(((width - x) / fullWidth) * Math.PI * 4) *
            this.window.height) /
            14) *
          this.k
        : ((Math.sin(((width - x) / fullWidth) * 2 * Math.PI + Math.PI) *
            (this.window.y +
              this.window.height * v.ty -
              (this.icon.y + this.icon.height * v.ty))) /
            7) *
          this.k;

    v.x = (x + offsetX) * propX;
    v.y = (y + offsetY + effectY) * propY;
  }

  _deformBottom(v, propX, propY) {
    const bottomBorderY =
      this.iconMonitor.y + this.iconMonitor.height - this.monitor.y;
    const expandHeight =
      bottomBorderY - this.icon.height - this.window.y - this.window.height;
    const fullHeight = safeDenom(
      bottomBorderY -
        this.icon.height -
        this.window.y -
        expandHeight * (1 - this.k)
    );
    const height = fullHeight - this.j * fullHeight;

    const y = v.ty * height;
    const x =
      v.tx * this.icon.width +
      v.tx * (this.window.width - this.icon.width) * (1 - this.j) * (1 - v.ty) +
      v.tx * (this.window.width - this.icon.width) * (1 - this.k) * v.ty;

    const offsetX =
      (this.icon.x - this.window.x) * (y / fullHeight) * this.k +
      (this.icon.x - this.window.x) * this.j;
    const offsetY =
      bottomBorderY -
      this.icon.height -
      this.window.y -
      height -
      expandHeight * (1 - this.k);
    const effectX =
      this.EFFECT === 'sine'
        ? ((Math.sin(((height - y) / fullHeight) * Math.PI * 4) *
            this.window.width) /
            14) *
          this.k
        : ((Math.sin(((height - y) / fullHeight) * 2 * Math.PI + Math.PI) *
            (this.window.x +
              this.window.width * v.tx -
              (this.icon.x + this.icon.width * v.tx))) /
            7) *
          this.k;

    v.x = (x + offsetX + effectX) * propX;
    v.y = (y + offsetY) * propY;
  }
}
