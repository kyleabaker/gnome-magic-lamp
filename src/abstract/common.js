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
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
  DEFAULT_SETTINGS,
  EFFECT_OPTIONS,
  SETTING_RANGES,
} from '../settings/data.js';
import {
  formatActorEffects,
  formatWindowTag,
  logger,
} from '../utils/logger.js';
import {
  isActorOnActiveWorkspace,
  isPrivilegedModalActive,
  resolveMonitorForWindow,
} from '../utils/shellCompat.js';

const DEFAULT_SPLIT = 0.3;
const ICON_EDGE_EPSILON = 40;
const DURATION_SCALE_MIN = 0.75;
const DURATION_SCALE_MAX = 1.5;
const MAX_DIAG_SIGNAL_LOGS = 20;
const OVERLAY_CONTAINER_NAME = 'gnome-magic-lamp-overlay';

/**
 * Resolves GNOME Shell's `modalDialogGroup` container under `Main.uiGroup`.
 * GNOME Shell exposes it on `Main.layoutManager.modalDialogGroup` (falling back
 * to `Main.modalDialogGroup` for simplified test mocks).
 *
 * @returns {object | null} Modal dialog group actor, or `null` when unavailable.
 */
function resolveModalDialogGroup() {
  return Main.layoutManager?.modalDialogGroup ?? Main.modalDialogGroup ?? null;
}

/**
 * Formats a numeric value compactly for diagnostic logs.
 *
 * @param {*} value - Raw value.
 * @returns {string} Rounded integer string or `'?'`.
 */
function fmtInt(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? String(Math.round(value))
    : '?';
}

/**
 * Formats a `{ x, y, width, height }` rectangle compactly for diagnostic logs.
 *
 * @param {{ x: number, y: number, width: number, height: number } | null} rect - Geometry rect.
 * @returns {string} Compact `x,y,wxH` string.
 */
function describeRect(rect) {
  if (!rect) return 'null';
  return `${fmtInt(rect.x)},${fmtInt(rect.y)},${fmtInt(rect.width)}x${fmtInt(rect.height)}`;
}

/**
 * Maps an `St.Side` enum value to a readable name for diagnostic logs.
 *
 * @param {number | null} side - `St.Side` value.
 * @returns {string} Side label.
 */
function describeSide(side) {
  switch (side) {
    case St.Side.TOP:
      return 'TOP';
    case St.Side.RIGHT:
      return 'RIGHT';
    case St.Side.BOTTOM:
      return 'BOTTOM';
    case St.Side.LEFT:
      return 'LEFT';
    default:
      return String(side);
  }
}

/**
 * Produces a short, non-sensitive scene-graph actor name for diagnostic logs.
 *
 * @param {object | null | undefined} node - Clutter actor or container.
 * @returns {string} Actor descriptor.
 */
function describeActor(node) {
  if (!node) return 'null';
  if (node === Main.uiGroup) return 'uiGroup';
  if (node === global.window_group) return 'window_group';
  if (node === global.top_window_group) return 'top_window_group';
  if (node === resolveModalDialogGroup()) return 'modalDialogGroup';
  if (node.name === OVERLAY_CONTAINER_NAME) return 'ml-overlay';
  if (node.meta_window) return `win(${formatWindowTag(node)})`;
  return (
    node.name ||
    node.constructor?.$gtype?.name ||
    node.constructor?.name ||
    'actor'
  );
}

/**
 * Computes `actor`'s stacking position and up to 3 sibling actors painted above it.
 *
 * @param {object} actor - Target actor.
 * @param {object | null | undefined} parent - Current parent container.
 * @returns {{ pos: string, above: string }} Stacking summary.
 */
function describeChildOrder(actor, parent) {
  const children = parent?.get_children?.() ?? parent?.children;
  if (!Array.isArray(children)) return { pos: '?', above: '?' };
  const idx = children.indexOf(actor);
  if (idx < 0) return { pos: `-1/${children.length}`, above: '?' };
  const aboveCount = children.length - 1 - idx;
  if (aboveCount === 0) {
    return { pos: `${idx}/${children.length}`, above: 'none' };
  }
  const sample = children
    .slice(idx + 1, idx + 3)
    .map(describeActor)
    .join(',');
  const suffix = aboveCount > 2 ? `+${aboveCount - 2}` : '';
  return { pos: `${idx}/${children.length}`, above: `${sample}${suffix}` };
}

/**
 * Reads an actor's stage view count safely.
 *
 * @param {object} actor - Clutter actor.
 * @returns {string} View count or `'?'`.
 */
function describeStageViews(actor) {
  const views = actor?.peek_stage_views?.();
  return Array.isArray(views) ? String(views.length) : '?';
}

/**
 * Reads an actor's transformed `[x, y]` position compactly.
 *
 * @param {object} actor - Clutter actor.
 * @returns {string} `x,y` string or `'?'`.
 */
function describeTransformedPos(actor) {
  const pos = actor?.get_transformed_position?.();
  if (!Array.isArray(pos) || pos.length < 2) return '?';
  return `${fmtInt(pos[0])},${fmtInt(pos[1])}`;
}

/**
 * Reads an actor's `[scaleX, scaleY]` compactly.
 *
 * @param {object} actor - Clutter actor.
 * @returns {string} `sx,sy` string or `'?'`.
 */
function describeScale(actor) {
  const scale = actor?.get_scale?.();
  if (!Array.isArray(scale) || scale.length < 2) return '?';
  return `${Number(scale[0]).toFixed(2)},${Number(scale[1]).toFixed(2)}`;
}

/**
 * Clamp and sanitize a numeric setting value.
 * Rejects booleans, symbols, and nullish values rather than coercing them.
 *
 * @param {*} value - Raw setting value.
 * @param {number} min - Minimum allowed value.
 * @param {number} max - Maximum allowed value.
 * @param {number} fallback - Default fallback if non-finite or invalid.
 * @param {boolean} [round=false] - Whether to round to the nearest integer.
 * @returns {number} Sanitized number within [min, max].
 */
function sanitizeNumber(value, min, max, fallback, round = false) {
  if (
    value === null ||
    value === undefined ||
    typeof value === 'boolean' ||
    typeof value === 'symbol'
  ) {
    return fallback;
  }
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
 * @returns {number} Finite number or 0 if non-finite or non-numeric.
 */
function toFiniteNumber(value, min = -Infinity) {
  if (
    value === null ||
    value === undefined ||
    typeof value === 'boolean' ||
    typeof value === 'symbol'
  ) {
    return 0;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(min, num);
}

/**
 * Checks whether point `(x, y)` lies inside `monitor`'s rectangle.
 *
 * @param {{ x: number, y: number, width: number, height: number }} monitor - Monitor rectangle.
 * @param {number} x - Global X coordinate.
 * @param {number} y - Global Y coordinate.
 * @param {boolean} [inclusive=false] - Whether far edges (`x + width`, `y + height`) are inclusive.
 * @returns {boolean} True when `(x, y)` lies within `monitor`.
 */
function monitorContainsPoint(monitor, x, y, inclusive = false) {
  if (inclusive) {
    return (
      x >= monitor.x &&
      x <= monitor.x + monitor.width &&
      y >= monitor.y &&
      y <= monitor.y + monitor.height
    );
  }
  return (
    x >= monitor.x &&
    x < monitor.x + monitor.width &&
    y >= monitor.y &&
    y < monitor.y + monitor.height
  );
}

function isUsableMonitor(monitor) {
  return Boolean(
    monitor &&
    Number.isFinite(monitor.x) &&
    Number.isFinite(monitor.y) &&
    Number.isFinite(monitor.width) &&
    Number.isFinite(monitor.height) &&
    (monitor.width > 0 || monitor.height > 0)
  );
}

/**
 * Computes squared Euclidean distance from `(x, y)` to the nearest point inside `monitor`.
 *
 * @param {{ x: number, y: number, width: number, height: number }} monitor - Monitor rectangle.
 * @param {number} x - Global X coordinate.
 * @param {number} y - Global Y coordinate.
 * @returns {number} Squared distance in pixels (0 when inside or on boundary).
 */
function distanceSqToMonitor(monitor, x, y) {
  const clampedX = Math.max(monitor.x, Math.min(x, monitor.x + monitor.width));
  const clampedY = Math.max(monitor.y, Math.min(y, monitor.y + monitor.height));
  const dx = x - clampedX;
  const dy = y - clampedY;
  return dx * dx + dy * dy;
}

/**
 * Finds the closest usable monitor to `(x, y)` (used when an auto-hidden dock
 * reports icon geometry slightly outside every monitor rectangle).
 *
 * @param {Array<{ x: number, y: number, width: number, height: number }>} monitors - Monitor list.
 * @param {number} x - Global X coordinate.
 * @param {number} y - Global Y coordinate.
 * @returns {{ x: number, y: number, width: number, height: number } | null} Nearest monitor or `null`.
 */
function findNearestMonitor(monitors, x, y) {
  let nearest = null;
  let bestDist = Infinity;
  for (const m of monitors) {
    if (!isUsableMonitor(m)) continue;
    const dist = distanceSqToMonitor(m, x, y);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = m;
    }
  }
  return nearest;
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
 * @typedef {object} DeformGeometry
 * @property {number} winPrimary - Window origin along primary axis relative to window monitor.
 * @property {number} winSizePrimary - Window size along primary axis.
 * @property {number} winSecondary - Window origin along secondary axis relative to window monitor.
 * @property {number} winSizeSecondary - Window size along secondary axis.
 * @property {number} iconSizePrimary - Icon size along primary axis (0 when snapped to border).
 * @property {number} iconSecondary - Icon origin along secondary axis relative to window monitor.
 * @property {number} iconSizeSecondary - Icon size along secondary axis.
 * @property {number} borderPrimary - Target monitor border offset along primary axis relative to window monitor.
 */

/**
 * Axis-agnostic Magic Lamp deformation math for near-edge dock sides (`LEFT` and `TOP`).
 * Primary axis is the axis perpendicular to the dock edge (`x` for LEFT, `y` for TOP);
 * secondary axis is parallel to the dock edge (`y` for LEFT, `x` for TOP).
 *
 * @param {number} texPrimary - Normalized vertex coordinate along the primary axis in [0, 1].
 * @param {number} texSecondary - Normalized vertex coordinate along the secondary axis in [0, 1].
 * @param {DeformGeometry} geometry - Axis-mapped window, icon, and near-border geometry.
 * @param {number} k - Taper progress in [0, 1].
 * @param {number} j - Collapse progress in [0, 1].
 * @param {string} effectMode - Wave style (`'default'` or `'sine'`).
 * @returns {[number, number]} Unscaled `[primaryCoord, secondaryCoord]` in window-local pixels.
 */
export function deformNearEdge(
  texPrimary,
  texSecondary,
  geometry,
  k,
  j,
  effectMode
) {
  const {
    winPrimary,
    winSizePrimary,
    winSecondary,
    winSizeSecondary,
    iconSizePrimary,
    iconSecondary,
    iconSizeSecondary,
    borderPrimary,
  } = geometry;
  const windowRelPrimary = winPrimary - borderPrimary;
  const span = safeDenom(
    winSizePrimary - iconSizePrimary + windowRelPrimary * k
  );
  const p = (span - j * span) * texPrimary;
  const s =
    (texSecondary * winSizeSecondary * (p + (span - p) * (1 - k))) / span +
    (texSecondary * iconSizeSecondary * (span - p) * k) / span;

  const offsetPrimary = iconSizePrimary - windowRelPrimary * k;
  const offsetSecondary =
    (iconSecondary - winSecondary) * ((span - p) / span) * k;
  const effectSecondary =
    effectMode === 'sine'
      ? ((Math.sin((p / span) * Math.PI * 4) * winSizeSecondary) / 14) * k
      : ((Math.sin((0.5 - (span - p) / span) * 2 * Math.PI) *
          (winSecondary +
            winSizeSecondary * texSecondary -
            (iconSecondary + iconSizeSecondary * texSecondary))) /
          7) *
        k;

  return [p + offsetPrimary, s + offsetSecondary + effectSecondary];
}

/**
 * Axis-agnostic Magic Lamp deformation math for far-edge dock sides (`RIGHT` and `BOTTOM`).
 * Primary axis is perpendicular to the dock edge (`x` for RIGHT, `y` for BOTTOM);
 * secondary axis is parallel to the dock edge (`y` for RIGHT, `x` for BOTTOM).
 *
 * @param {number} texPrimary - Normalized vertex coordinate along the primary axis in [0, 1].
 * @param {number} texSecondary - Normalized vertex coordinate along the secondary axis in [0, 1].
 * @param {DeformGeometry} geometry - Axis-mapped window, icon, and far-border geometry.
 * @param {number} k - Taper progress in [0, 1].
 * @param {number} j - Collapse progress in [0, 1].
 * @param {string} effectMode - Wave style (`'default'` or `'sine'`).
 * @returns {[number, number]} Unscaled `[primaryCoord, secondaryCoord]` in window-local pixels.
 */
export function deformFarEdge(
  texPrimary,
  texSecondary,
  geometry,
  k,
  j,
  effectMode
) {
  const {
    winPrimary,
    winSizePrimary,
    winSecondary,
    winSizeSecondary,
    iconSizePrimary,
    iconSecondary,
    iconSizeSecondary,
    borderPrimary,
  } = geometry;
  const expandSpan =
    borderPrimary - iconSizePrimary - winPrimary - winSizePrimary;
  const fullSpan = safeDenom(
    borderPrimary - iconSizePrimary - winPrimary - expandSpan * (1 - k)
  );
  const span = fullSpan - j * fullSpan;

  const p = texPrimary * span;
  const s =
    texSecondary * iconSizeSecondary +
    texSecondary *
      (winSizeSecondary - iconSizeSecondary) *
      (1 - j) *
      (1 - texPrimary) +
    texSecondary *
      (winSizeSecondary - iconSizeSecondary) *
      (1 - k) *
      texPrimary;

  const offsetPrimary =
    borderPrimary - iconSizePrimary - winPrimary - span - expandSpan * (1 - k);
  const offsetSecondary =
    (iconSecondary - winSecondary) * (p / fullSpan) * k +
    (iconSecondary - winSecondary) * j;
  const effectSecondary =
    effectMode === 'sine'
      ? ((Math.sin(((span - p) / fullSpan) * Math.PI * 4) * winSizeSecondary) /
          14) *
        k
      : ((Math.sin(((span - p) / fullSpan) * 2 * Math.PI + Math.PI) *
          (winSecondary +
            winSizeSecondary * texSecondary -
            (iconSecondary + iconSizeSecondary * texSecondary))) /
          7) *
        k;

  return [p + offsetPrimary, s + offsetSecondary + effectSecondary];
}

/**
 * AbstractCommonMagicLampEffect
 * Abstract base class for implementing a Magic Lamp animation effect.
 */
export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
  static {
    GObject.registerClass({ GTypeName: 'GnomeMagicLamp_AbstractEffect' }, this);
  }

  /**
   * Initializes effect state and sanitizes user settings without retaining
   * any closure references to the target actor or extension instance.
   *
   * @param {object} [params={}] - Initialization parameters.
   * @param {object} [params.settingsData] - Settings accessor map from `createSettingsData`.
   * @param {() => { x: number, y: number, width: number, height: number }} [params.getIcon] - One-shot resolver for target icon rectangle.
   * @param {{ x: number, y: number, width: number, height: number }} [params.icon] - Direct target icon rectangle (used when `getIcon` is omitted).
   * @param {(effect: AbstractCommonMagicLampEffect) => void} [params.onDestroy] - Callback invoked once when teardown begins.
   */
  _init(params = {}) {
    super._init();

    this.settingsData = params.settingsData;
    this._traceId = params.traceId ?? null;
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
    this._rawIcon = { ...this.icon };

    this.monitor = this._createRect();
    this.iconMonitor = this._createRect();
    this.window = this._createRect();
    this.isMinimizeEffect = false;
    this.progress = 0;
    this.k = 0;
    this.j = 0;
    this.split = DEFAULT_SPLIT;
    this.newFrameEvent = null;
    this.completedEvent = null;
    this.timerId = null;
    this.iconPosition = null;
    this.toTheBorder = true;
    this._deformSide = null;
    this._borderPrimary = null;
    this._deformGeom = {
      winPrimary: 0,
      winSizePrimary: 0,
      winSecondary: 0,
      winSizeSecondary: 0,
      iconSizePrimary: 0,
      iconSecondary: 0,
      iconSizeSecondary: 0,
      borderPrimary: 0,
    };
    this._originalParent = null;
    this._overlayContainer = null;
    this._overlayDestroyId = null;
    this._isDestroying = false;
    this._isDetaching = false;
    this._completed = false;
    this._actorDestroyed = false;
    this._actorDestroyId = null;
    this._diagStartMs = 0;
    this._diagFrames = 0;
    this._diagFirstProgress = null;
    this._diagLastProgress = null;
    this._diagMidLogged = false;
    this._diagDeformCalls = 0;
    this._diagDeformSkipped = 0;
    this._diagDeformFirstSample = null;
    this._diagDeformMidSample = null;
    this._diagDeformSkipSample = null;
    this._diagParentChanges = 0;
    this._diagEventCount = 0;
    this._diagSignalIds = [];
    this._diagTimelineSignalIds = [];
    this._diagWinTag = '';

    this.EPSILON = ICON_EDGE_EPSILON;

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

  /**
   * Creates an empty `{ x, y, width, height }` geometry rectangle.
   *
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  _createRect() {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  /**
   * Prefix string correlating all log lines emitted by this effect instance.
   *
   * @returns {string} Trace prefix or empty string.
   */
  _logPrefix() {
    return this._traceId !== null ? `[tx#${this._traceId}] ` : '';
  }

  /**
   * Milliseconds elapsed since `vfunc_set_actor` initialized this effect.
   *
   * @returns {number} Elapsed wall-clock milliseconds.
   */
  _elapsedMs() {
    return this._diagStartMs > 0 ? Date.now() - this._diagStartMs : 0;
  }

  /**
   * Emits a rate-limited diagnostic actor/timeline event log when logging is enabled.
   *
   * @param {string} message - Compact event payload.
   */
  _logDiagEvent(message) {
    if (!this.ENABLE_LOGGING) return;
    this._diagEventCount++;
    if (this._diagEventCount > MAX_DIAG_SIGNAL_LOGS) return;
    const capNote =
      this._diagEventCount === MAX_DIAG_SIGNAL_LOGS ? ' (cap)' : '';
    logger.log(
      true,
      `${this._logPrefix()}${message} +${this._elapsedMs()}ms${capNote}`
    );
  }

  /**
   * Attaches temporary logging-only signal observers to `actor` and `timerId`.
   * All handlers are tracked and disconnected during `_stopTimeline()` / `destroy()`.
   *
   * @param {Clutter.Actor} actor - Animated window actor.
   */
  _attachDiagnosticObservers(actor) {
    if (!this.ENABLE_LOGGING) return;

    const connectActorSignal = (signalName, handler) => {
      if (typeof actor.connect !== 'function') return;
      try {
        const id = actor.connect(signalName, handler);
        if (id) this._diagSignalIds.push(id);
      } catch (e) {
        logger.warn(
          true,
          `${this._logPrefix()}diag signal ${signalName} skipped: ${e?.message ?? e}`
        );
      }
    };

    connectActorSignal('parent-set', (_act, oldParent) => {
      this._diagParentChanges++;
      const curParent = actor.get_parent?.();
      const ord = describeChildOrder(actor, curParent);
      this._logDiagEvent(
        `sig parent-set old=${describeActor(oldParent)} new=${describeActor(curParent)}(${ord.pos}) above=${ord.above} vis=${actor.visible} map=${actor.is_mapped?.() ?? '?'}`
      );
    });
    connectActorSignal('notify::visible', () => {
      this._logDiagEvent(
        `sig notify::visible vis=${actor.visible} pvis=${actor.get_paint_visibility?.() ?? '?'} map=${actor.is_mapped?.() ?? '?'} par=${describeActor(actor.get_parent?.())}`
      );
    });
    connectActorSignal('notify::mapped', () => {
      this._logDiagEvent(
        `sig notify::mapped map=${actor.is_mapped?.() ?? '?'} vis=${actor.visible} views=${describeStageViews(actor)} par=${describeActor(actor.get_parent?.())}`
      );
    });
    connectActorSignal('notify::opacity', () => {
      this._logDiagEvent(
        `sig notify::opacity op=${actor.get_opacity?.() ?? actor.opacity ?? '?'}`
      );
    });
    connectActorSignal('show', () => {
      this._logDiagEvent(
        `sig show vis=${actor.visible} map=${actor.is_mapped?.() ?? '?'}`
      );
    });
    connectActorSignal('hide', () => {
      this._logDiagEvent(
        `sig hide vis=${actor.visible} map=${actor.is_mapped?.() ?? '?'} par=${describeActor(actor.get_parent?.())}`
      );
    });
    connectActorSignal('stage-views-changed', () => {
      this._logDiagEvent(
        `sig stage-views views=${describeStageViews(actor)} play=${this.timerId?.is_playing?.() ?? '?'} map=${actor.is_mapped?.() ?? '?'}`
      );
    });
    connectActorSignal('transitions-completed', () => {
      this._logDiagEvent(
        `sig transitions-completed op=${actor.get_opacity?.() ?? actor.opacity ?? '?'} sc=${describeScale(actor)}`
      );
    });

    if (typeof this.timerId?.connect === 'function') {
      for (const [signalName, handler] of [
        [
          'stopped',
          (_timer, isFinished) => {
            this._logDiagEvent(
              `tl stopped fin=${isFinished} el=${fmtInt(this.timerId?.get_elapsed_time?.())} p=${Number(this.timerId?.get_progress?.() ?? 0).toFixed(3)}`
            );
          },
        ],
        [
          'paused',
          () => {
            this._logDiagEvent(
              `tl paused el=${fmtInt(this.timerId?.get_elapsed_time?.())} p=${Number(this.timerId?.get_progress?.() ?? 0).toFixed(3)}`
            );
          },
        ],
      ]) {
        try {
          const id = this.timerId.connect(signalName, handler);
          if (id) this._diagTimelineSignalIds.push(id);
        } catch (e) {
          logger.warn(
            true,
            `${this._logPrefix()}diag timeline ${signalName} skipped: ${e?.message ?? e}`
          );
        }
      }
    }
  }

  /**
   * Disconnects any temporary logging-only signal observers attached to `actor`.
   *
   * @param {Clutter.Actor} actor - Target window actor.
   */
  _disconnectDiagnosticActorObservers(actor) {
    if (!this._diagSignalIds?.length) return;
    if (
      !this._isActorDestroyed(actor) &&
      typeof actor?.disconnect === 'function'
    ) {
      for (const id of this._diagSignalIds) {
        try {
          actor.disconnect(id);
        } catch {
          // Ignore teardown disconnect races on diagnostic observers.
        }
      }
    }
    this._diagSignalIds = [];
  }

  /**
   * Clutter lifecycle hook invoked when the effect is attached to or detached from an actor.
   * Captures monitor/window geometry, reparents the actor into an isolated overlay below
   * `Main.layoutManager.modalDialogGroup`, and starts the frame-clock-driven `Clutter.Timeline`.
   *
   * @param {Clutter.Actor | null} actor - Target window actor, or `null` when detaching.
   */
  vfunc_set_actor(actor) {
    if (!actor) {
      this._isDetaching = true;
      this.destroy('detach');
      super.vfunc_set_actor(actor);
      return;
    }

    super.vfunc_set_actor(actor);

    if (this.initialized || this._isDestroying) return;
    this.initialized = true;
    this._diagStartMs = Date.now();
    if (this.ENABLE_LOGGING) {
      this._diagWinTag = formatWindowTag(actor);
    }

    this.monitor =
      resolveMonitorForWindow(Main.layoutManager, actor?.meta_window) ??
      this._createRect();

    // Read geometry BEFORE re-parenting
    const rawX = actor.get_x?.();
    const rawY = actor.get_y?.();
    const size = actor.get_size?.();
    const [rawW, rawH] = Array.isArray(size) ? size : [0, 0];
    this.window.x = toFiniteNumber(rawX) - this.monitor.x;
    this.window.y = toFiniteNumber(rawY) - this.monitor.y;
    this.window.width = toFiniteNumber(rawW, 0);
    this.window.height = toFiniteNumber(rawH, 0);

    this._initializeIconPosition();
    this.set_n_tiles(this.X_TILES, this.Y_TILES);

    // Re-parent into an isolated overlay inside Main.uiGroup below modalDialogGroup
    this._originalParent = actor.get_parent();
    const origParentName = this.ENABLE_LOGGING
      ? describeActor(this._originalParent)
      : '';
    const origOrder = this.ENABLE_LOGGING
      ? describeChildOrder(actor, this._originalParent)
      : null;
    const reparentMode = this._reparentToOverlay(actor);

    // Scale factor helps avoid crazy-fast durations for small windows and slow for big ones for a more consistent perception.
    const windowArea = Math.max(0, this.window.width * this.window.height);
    const monitorArea = this.monitor.width * this.monitor.height;
    const areaRatio = monitorArea > 0 ? windowArea / monitorArea : 1;
    const scaleFactor = Math.max(
      DURATION_SCALE_MIN,
      Math.min(DURATION_SCALE_MAX, areaRatio)
    );
    const duration = Math.max(1, Math.round(this.DURATION * scaleFactor));

    this.timerId = new Clutter.Timeline({
      actor,
      duration,
    });
    this.newFrameEvent = this.timerId.connect(
      'new-frame',
      this.on_tick_elapsed.bind(this)
    );
    this.completedEvent = this.timerId.connect('completed', () =>
      this.destroy('completed')
    );
    this._attachDiagnosticObservers(actor);
    this.timerId.start();

    // Safely abort/destroy animation if monitor layout changes or actor is destroyed mid-flight
    this._monitorsChangedId =
      Main.layoutManager?.connect?.('monitors-changed', () =>
        this.destroy('monitors-changed')
      ) ?? null;
    this._actorDestroyId =
      actor.connect?.('destroy', () => {
        this._actorDestroyed = true;
        this._skipMetaUnminimize = true;
        this.destroy('actor-destroy');
      }) ?? null;

    if (this.ENABLE_LOGGING) {
      const pfx = this._logPrefix();
      const mw = actor.meta_window;
      const monIdx = mw?.get_monitor?.() ?? '?';
      const stSettings = St.Settings?.get?.();
      const slowDown = stSettings?.slow_down_factor ?? '?';
      const redMot = stSettings?.reduced_motion ?? '?';
      const newParent = actor.get_parent?.();
      const newOrder = describeChildOrder(actor, newParent);
      const op = actor.get_opacity?.() ?? actor.opacity ?? '?';
      const hasMainModal = Boolean(Main.modalDialogGroup);
      const hasLmModal = Boolean(Main.layoutManager?.modalDialogGroup);
      logger.log(
        true,
        `${pfx}init-geom win=${this._diagWinTag} act=${fmtInt(rawX)},${fmtInt(rawY)},${fmtInt(rawW)}x${fmtInt(rawH)} loc=${describeRect(this.window)} mon=${monIdx}:${describeRect(this.monitor)} monSz=${Boolean(mw?.is_monitor_sized?.())}`
      );
      logger.log(
        true,
        `${pfx}init-icon raw=${describeRect(this._rawIcon)} snap=${describeRect(this.icon)} iMon=${describeRect(this.iconMonitor)} side=${describeSide(this.iconPosition)} dur=${duration} sc=${scaleFactor.toFixed(2)} slow=${slowDown} rm=${redMot}`
      );
      logger.log(
        true,
        `${pfx}init-actor par=${origParentName}(${origOrder?.pos})->${describeActor(newParent)}(${newOrder.pos}) ov=${this._describeOverlayOrder()} mode=${reparentMode} above=${newOrder.above} vis=${actor.visible} pvis=${actor.get_paint_visibility?.() ?? '?'} map=${actor.is_mapped?.() ?? '?'} op=${op} sc=${describeScale(actor)}`
      );
      logger.log(
        true,
        `${pfx}init-pipe tex=${Boolean(actor.get_texture?.())} alloc=${actor.has_allocation?.() ?? '?'} views=${describeStageViews(actor)} play=${this.timerId.is_playing?.() ?? '?'} tpos=${describeTransformedPos(actor)} clip=${Boolean(actor.has_clip ?? actor.clip_to_allocation)} mGrp=${hasMainModal}/${hasLmModal} showWs=${mw?.showing_on_its_workspace?.() ?? '?'} min=${Boolean(mw?.minimized)}`
      );
      logger.log(true, `${pfx}Effect initialized.`);
    }
  }

  /**
   * Resolves which monitor hosts the explicit icon rectangle: prefers a half-open
   * center hit, then an inclusive origin hit, then the nearest usable monitor
   * (handling auto-hidden docks positioned just off-screen), falling back to `this.monitor`.
   *
   * @returns {{ x: number, y: number, width: number, height: number }}
   */
  _resolveIconMonitor() {
    const monitors = Main.layoutManager?.monitors || [];
    const iconCenterX = this.icon.x + this.icon.width / 2;
    const iconCenterY = this.icon.y + this.icon.height / 2;

    const match =
      monitors.find((m) => monitorContainsPoint(m, iconCenterX, iconCenterY)) ??
      monitors.find((m) =>
        monitorContainsPoint(m, this.icon.x, this.icon.y, true)
      );

    if (match && (match.width !== 0 || match.height !== 0)) {
      return match;
    }
    return (
      findNearestMonitor(monitors, iconCenterX, iconCenterY) ?? this.monitor
    );
  }

  /**
   * Resolves the monitor hosting the target icon and converts icon coordinates
   * into the window monitor's local coordinate frame before determining the dock side.
   */
  _initializeIconPosition() {
    const hasExplicitIcon = this.icon.width > 0 || this.icon.height > 0;
    if (hasExplicitIcon) {
      this.iconMonitor = this._resolveIconMonitor();
    } else {
      this.icon.x = this.monitor.x + this.monitor.width / 2;
      this.icon.y = this.monitor.y + this.monitor.height;
      this.iconMonitor = this.monitor;
    }

    [this.icon.x, this.icon.y] = [
      this.icon.x - this.monitor.x,
      this.icon.y - this.monitor.y,
    ];

    this._determineIconSide();
  }

  /**
   * Computes the target edge border offset in `this.monitor`'s local coordinate frame.
   *
   * @param {number} side - Resolved `St.Side` on `this.iconMonitor`.
   * @returns {number | null} Primary-axis border offset relative to `this.monitor`.
   */
  _resolveBorderPrimary(side) {
    switch (side) {
      case St.Side.BOTTOM:
        return this.iconMonitor.y + this.iconMonitor.height - this.monitor.y;
      case St.Side.LEFT:
        return this.iconMonitor.x - this.monitor.x;
      case St.Side.RIGHT:
        return this.iconMonitor.x + this.iconMonitor.width - this.monitor.x;
      case St.Side.TOP:
        return this.iconMonitor.y - this.monitor.y;
      default:
        return null;
    }
  }

  /**
   * Selects the deformation adapter relative to the window's position so docks
   * resting on an inner shared seam between monitors (or opposite an off-screen
   * window) deform smoothly toward `borderPrimary` instead of collapsing at `k = 1`.
   *
   * @param {number} side - Resolved `St.Side` on `this.iconMonitor`.
   * @param {number | null} borderPrimary - Border offset relative to `this.monitor`.
   * @returns {Function | null} Bound-compatible side deformation method.
   */
  _resolveDeformSide(side, borderPrimary) {
    if (borderPrimary === null) return null;
    switch (side) {
      case St.Side.LEFT:
        return borderPrimary >= this.window.x + this.window.width
          ? this._deformRight
          : this._deformLeft;
      case St.Side.RIGHT:
        return borderPrimary <= this.window.x
          ? this._deformLeft
          : this._deformRight;
      case St.Side.TOP:
        return borderPrimary >= this.window.y + this.window.height
          ? this._deformBottom
          : this._deformTop;
      case St.Side.BOTTOM:
        return borderPrimary <= this.window.y
          ? this._deformTop
          : this._deformBottom;
      default:
        return null;
    }
  }

  /**
   * Classifies which edge of `this.iconMonitor` (`TOP`, `RIGHT`, `BOTTOM`, or `LEFT`)
   * hosts the target icon, snaps the icon coordinate to that border when `toTheBorder`
   * is enabled, and caches the corresponding per-vertex deformation function.
   */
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

    this._borderPrimary = this._resolveBorderPrimary(this.iconPosition);

    // Snap icon coordinate to the resolved border after final side selection
    if (this.toTheBorder && this._borderPrimary !== null) {
      if (
        this.iconPosition === St.Side.LEFT ||
        this.iconPosition === St.Side.RIGHT
      ) {
        this.icon.x = this._borderPrimary;
        this.icon.width = 0;
      } else {
        this.icon.y = this._borderPrimary;
        this.icon.height = 0;
      }
    }

    // Cache window-relative deformation pointer (eliminates per-vertex branching & inner-seam collapse)
    this._deformSide = this._resolveDeformSide(
      this.iconPosition,
      this._borderPrimary
    );
  }

  /**
   * Halts the active `Clutter.Timeline` and disconnects its frame and completion signals.
   */
  _stopTimeline() {
    if (!this.timerId) return;

    const timer = this.timerId;
    if (this._diagTimelineSignalIds?.length) {
      for (const id of this._diagTimelineSignalIds) {
        try {
          timer.disconnect(id);
        } catch {
          // Ignore teardown disconnect races on diagnostic observers.
        }
      }
      this._diagTimelineSignalIds = [];
    }

    timer.stop(); // Ensure timeline halts immediately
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

  /**
   * Formats the isolated overlay container's index inside its parent (`Main.uiGroup`).
   *
   * @returns {string} Position string (`idx/len`) or `'-'` when no overlay exists.
   */
  _describeOverlayOrder() {
    if (!this._overlayContainer) return '-';
    return describeChildOrder(
      this._overlayContainer,
      this._overlayContainer.get_parent?.()
    ).pos;
  }

  /**
   * Inserts `overlay` into `Main.uiGroup` beneath `Main.layoutManager.modalDialogGroup`
   * when available, falling back to `Main.uiGroup.add_child`.
   *
   * @param {Clutter.Actor} overlay - Isolated overlay container.
   * @returns {string} Diagnostic reparent mode label.
   */
  _attachOverlayToUiGroup(overlay) {
    const modalGroup = resolveModalDialogGroup();
    if (
      modalGroup?.get_parent?.() === Main.uiGroup &&
      typeof Main.uiGroup.insert_child_below === 'function'
    ) {
      Main.uiGroup.insert_child_below(overlay, modalGroup);
      return 'overlay-below-modal';
    }
    Main.uiGroup.add_child(overlay);
    return 'overlay-top';
  }

  /**
   * Re-attaches a detached `actor` to `preferredParent` or falls back to `global.window_group`.
   *
   * @param {Clutter.Actor} actor - Potentially orphaned window actor.
   * @param {object | null} preferredParent - Original parent container.
   */
  _rescueDetachedActor(actor, preferredParent) {
    if (actor.get_parent?.()) return;
    try {
      preferredParent?.add_child?.(actor);
    } catch {
      global.window_group?.add_child?.(actor);
    }
    if (!actor.get_parent?.()) {
      global.window_group?.add_child?.(actor);
    }
  }

  /**
   * Returns whether `actor` has already been destroyed (via our signal handler
   * or `Meta.WindowActor.is_destroyed()` when detached before `actor::destroy`).
   *
   * @param {Clutter.Actor | null | undefined} actor - Window actor to check.
   * @returns {boolean} True when the actor is destroyed.
   */
  _isActorDestroyed(actor) {
    return this._actorDestroyed || Boolean(actor?.is_destroyed?.());
  }

  /**
   * Detaches and destroys an empty leftover `gnome-magic-lamp-overlay` container
   * encountered when recovering an actor from a previous reparent failure.
   *
   * @param {Clutter.Actor} staleOverlay - Previous overlay container.
   */
  _cleanupStaleOverlay(staleOverlay) {
    try {
      const remaining =
        staleOverlay.get_children?.() ?? staleOverlay.children ?? [];
      if (remaining.length > 0) return;
      staleOverlay.get_parent?.()?.remove_child?.(staleOverlay);
      staleOverlay.destroy?.();
    } catch (e) {
      logger.warn(
        this.ENABLE_LOGGING,
        `[reparent] Failed to clean up stale overlay: ${e?.message ?? e}`
      );
    }
  }

  /**
   * Moves `actor` into a dedicated, non-reactive `Clutter.Actor` overlay inside
   * `Main.uiGroup` below `Main.layoutManager.modalDialogGroup`. Isolating `actor`
   * as the sole child ensures stacking updates against `actor.get_parent()` (such as
   * `parent.set_child_below_sibling(actor, null)`) cannot lower the window behind
   * `global.window_group` and the desktop wallpaper.
   *
   * If `actor` was left inside a stale `gnome-magic-lamp-overlay` from an earlier
   * teardown failure, normalizes `_originalParent` back to `global.window_group`
   * and cleans up the orphaned container.
   *
   * @param {Clutter.Actor} actor - Animated window actor.
   * @returns {string} Diagnostic reparent mode label.
   */
  _reparentToOverlay(actor) {
    const currentParent = this._originalParent;
    if (!currentParent || !Main.uiGroup) return 'none';
    if (currentParent === Main.uiGroup) return 'already-uiGroup';

    const isStaleOverlay = currentParent.name === OVERLAY_CONTAINER_NAME;
    if (isStaleOverlay) {
      this._originalParent = global.window_group ?? null;
    }

    const overlay = new Clutter.Actor({
      name: OVERLAY_CONTAINER_NAME,
      reactive: false,
      clip_to_allocation: false,
      x: 0,
      y: 0,
    });
    const mode = this._attachOverlayToUiGroup(overlay);
    this._overlayContainer = overlay;
    this._overlayDestroyId =
      overlay.connect?.('destroy', () => {
        this._overlayDestroyId = null;
        this._overlayContainer = null;
        if (!this._isDestroying) {
          this.destroy('overlay-destroy');
        }
      }) ?? null;

    try {
      currentParent.remove_child(actor);
      overlay.add_child(actor);
    } catch (err) {
      this._rescueDetachedActor(actor, this._originalParent ?? currentParent);
      this._originalParent = null;
      this._destroyOverlayContainer(actor);
      throw err;
    }

    if (isStaleOverlay) {
      this._cleanupStaleOverlay(currentParent);
      return `${mode}-recovered`;
    }
    return mode;
  }

  /**
   * Detaches and destroys the per-effect overlay container when it holds no live
   * window actors, preventing leaked `Clutter.Actor` instances in `Main.uiGroup`.
   *
   * @param {Clutter.Actor | null} [actor=null] - Actor associated with this effect.
   */
  _destroyOverlayContainer(actor = null) {
    const overlay = this._overlayContainer;
    const overlayDestroyId = this._overlayDestroyId;
    this._overlayContainer = null;
    this._overlayDestroyId = null;
    if (!overlay) return;

    try {
      if (overlayDestroyId && typeof overlay.disconnect === 'function') {
        overlay.disconnect(overlayDestroyId);
      }
      const isDestroyed = this._isActorDestroyed(actor);
      const children = overlay.get_children?.() ?? overlay.children ?? [];
      const hasLiveChild = children.some(
        (child) => child !== actor || !isDestroyed
      );
      if (hasLiveChild) return;

      overlay.get_parent?.()?.remove_child?.(overlay);
      overlay.destroy?.();
    } catch (e) {
      logger.warn(
        this.ENABLE_LOGGING,
        `[destroy] Failed to clean up overlay container: ${e?.message ?? e}`
      );
    }
  }

  /**
   * Restores `actor` from its isolated overlay container (or `Main.uiGroup`)
   * back to its original parent container, falling back to `global.window_group`
   * if reparenting throws, and cleans up the overlay container.
   *
   * @param {Clutter.Actor} actor - Animated window actor.
   */
  _restoreActorParent(actor) {
    const originalParent = this._originalParent;
    const expectedParent = this._overlayContainer ?? Main.uiGroup;
    this._originalParent = null;

    try {
      if (
        this._isActorDestroyed(actor) ||
        !originalParent ||
        originalParent === Main.uiGroup
      ) {
        return;
      }

      if (
        actor.get_parent() !== expectedParent ||
        typeof originalParent.add_child !== 'function'
      ) {
        if (this.ENABLE_LOGGING) {
          logger.log(
            true,
            `${this._logPrefix()}restore-skip curPar=${describeActor(actor.get_parent?.())} origPar=${describeActor(originalParent)}`
          );
        }
        return;
      }

      try {
        expectedParent.remove_child(actor);
        originalParent.add_child(actor);
      } catch (e) {
        if (!actor.get_parent?.()) {
          global.window_group?.add_child?.(actor);
        }
        logger.warn(
          this.ENABLE_LOGGING,
          `[destroy] Failed to restore original parent: ${e?.message ?? e}`
        );
      }
    } finally {
      this._destroyOverlayContainer(actor);
    }
  }

  /**
   * Emits compact diagnostic teardown summary lines before stopping the timeline
   * and restoring the actor's original parent container.
   *
   * @param {*} reason - Teardown trigger tag.
   * @param {Clutter.Actor | null} actor - Attached window actor, if still present.
   */
  _logDestroySummary(reason, actor) {
    const destroyReason = typeof reason === 'string' ? reason : 'unknown';
    const pfx = this._logPrefix();
    const firstP =
      this._diagFirstProgress === null
        ? '-'
        : this._diagFirstProgress.toFixed(3);
    const lastP =
      this._diagLastProgress === null ? '-' : this._diagLastProgress.toFixed(3);
    const tlPlay = this.timerId?.is_playing?.() ?? '?';
    const tlEl = fmtInt(this.timerId?.get_elapsed_time?.());
    logger.log(
      true,
      `${pfx}destroy reason=${destroyReason} win=${this._diagWinTag || formatWindowTag(actor)} +${this._elapsedMs()}ms tl=${tlEl}ms/${tlPlay} fr=${this._diagFrames} p=${firstP}..${lastP} k=${this.k.toFixed(2)} j=${this.j.toFixed(2)} def=${this._diagDeformCalls}/${this._diagDeformSkipped} pChg=${this._diagParentChanges}`
    );
    if (actor) {
      const curParent = actor.get_parent?.();
      const ord = describeChildOrder(actor, curParent);
      const op = actor.get_opacity?.() ?? actor.opacity ?? '?';
      const mw = actor.meta_window;
      const wsAnim = Boolean(Main.wm?._workspaceAnimation?._switchData);
      logger.log(
        true,
        `${pfx}destroy-actor par=${describeActor(curParent)}(${ord.pos}) ov=${this._describeOverlayOrder()} above=${ord.above} vis=${actor.visible} pvis=${actor.get_paint_visibility?.() ?? '?'} map=${actor.is_mapped?.() ?? '?'} op=${op} views=${describeStageViews(actor)}`
      );
      logger.log(
        true,
        `${pfx}destroy-env min=${Boolean(mw?.minimized)} mod=${Main.modalCount ?? 0}/${Main.actionMode ?? '?'} wsAnim=${wsAnim} fx=[${formatActorEffects(actor)}]`
      );
    } else {
      logger.log(true, `${pfx}destroy-actor actor=null`);
    }
    if (
      this._diagDeformFirstSample ||
      this._diagDeformMidSample ||
      this._diagDeformSkipSample
    ) {
      logger.log(
        true,
        `${pfx}deform-sample first=[${this._diagDeformFirstSample ?? '-'}] mid=[${this._diagDeformMidSample ?? '-'}] skip=[${this._diagDeformSkipSample ?? '-'}]`
      );
    }
  }

  /**
   * Idempotently halts the timeline, disconnects all signal handlers, restores
   * the actor's original parent container, removes the effect, invokes `destroy_actor`
   * at most once, and releases external object references.
   *
   * @param {string} [reason='unknown'] - Diagnostic teardown reason label.
   */
  destroy(reason = 'unknown') {
    if (this._isDestroying) return;
    this._isDestroying = true;
    this._onDestroy?.(this);
    this._onDestroy = null;

    if (this._monitorsChangedId) {
      Main.layoutManager?.disconnect?.(this._monitorsChangedId);
      this._monitorsChangedId = null;
    }

    const actor = this.get_actor();
    if (this.ENABLE_LOGGING) {
      this._logDestroySummary(reason, actor);
    }

    this._stopTimeline();

    if (actor) {
      if (this._isActorDestroyed(actor)) {
        this._actorDestroyed = true;
        this._skipMetaUnminimize = true;
      }
      this._disconnectDiagnosticActorObservers(actor);
      if (this._actorDestroyId && !this._actorDestroyed) {
        actor.disconnect?.(this._actorDestroyId);
      }
      this._actorDestroyId = null;

      // Restore original parent safely before removing the effect
      this._restoreActorParent(actor);

      if (!this._isDetaching) {
        actor.remove_effect(this);
      }
      if (!this._completed) {
        this._completed = true;
        this.destroy_actor(actor);
      }
    }

    this._destroyOverlayContainer(actor);
    this._diagSignalIds = [];
    this._diagTimelineSignalIds = [];
    this._rawIcon = null;
    this._originalParent = null;
    this._borderPrimary = null;
    this.settingsData = null;
    this.monitor = null;
    this.iconMonitor = null;
    this._deformSide = null;
  }

  /**
   * Subclass hook invoked once during `destroy()` to notify GNOME Shell that
   * the minimize or unminimize transition has completed.
   *
   * @param {Clutter.Actor} _actor - The affected window actor.
   */
  // eslint-disable-next-line no-unused-vars
  destroy_actor(_actor) {} // NOSONAR

  /**
   * Normalizes timeline progress to `[0, 1]` and resolves a valid phase split in `(0, 1)`.
   *
   * @param {number} progress - Raw timeline progress.
   * @returns {{ p: number, split: number }} Clamped progress and validated split point.
   */
  _normalizeProgress(progress) {
    const p = Number.isFinite(progress)
      ? Math.max(0, Math.min(1, progress))
      : 0;
    const split =
      Number.isFinite(this.split) && this.split > 0 && this.split < 1
        ? this.split
        : DEFAULT_SPLIT;
    return { p, split };
  }

  /**
   * Normalizes `progress` and delegates to `_applyProgress(p, split)` to update
   * deformation parameters `k` and `j`.
   *
   * @param {number} progress - Raw timeline progress.
   */
  update_progress(progress) {
    const { p, split } = this._normalizeProgress(progress);
    this._applyProgress(p, split);
  }

  /**
   * Subclass hook applying normalized progress `p` in `[0, 1]` and phase split `split` in `(0, 1)`
   * to update `this.k` and `this.j`.
   *
   * @param {number} _p - Clamped progress in [0, 1].
   * @param {number} _split - Phase split threshold in (0, 1).
   */
  // eslint-disable-next-line no-unused-vars
  _applyProgress(_p, _split) {} // NOSONAR

  /**
   * Called on each frame of the animation timeline.
   * Updates the deformation parameters and triggers redraw.
   *
   * @param {Clutter.Timeline} timer - Timeline instance.
   * @param {number} _msecs - Milliseconds elapsed.
   */
  // eslint-disable-next-line no-unused-vars
  on_tick_elapsed(timer, _msecs) {
    const currentActor = this.get_actor?.() ?? this.actor;
    if (Main.overview?.visible) {
      this.destroy('overview-visible');
      return;
    }
    if (isPrivilegedModalActive(Main, Shell.ActionMode)) {
      this.destroy('privileged-modal');
      return;
    }
    if (!isActorOnActiveWorkspace(currentActor, global.workspace_manager)) {
      this._skipMetaUnminimize = true;
      this.destroy('inactive-workspace');
      return;
    }

    this.progress = timer.get_progress();
    this.update_progress(this.progress);
    this._diagFrames++;
    if (this._diagFirstProgress === null) {
      this._diagFirstProgress = this.progress;
    }
    this._diagLastProgress = this.progress;

    if (
      this.ENABLE_LOGGING &&
      (this._diagFrames === 1 || (!this._diagMidLogged && this.progress >= 0.5))
    ) {
      const tag = this._diagFrames === 1 ? 'tick#1' : 'tick-mid';
      if (this.progress >= 0.5) this._diagMidLogged = true;
      const par = currentActor?.get_parent?.();
      const ord = describeChildOrder(currentActor, par);
      const op = currentActor?.get_opacity?.() ?? currentActor?.opacity ?? '?';
      logger.log(
        true,
        `${this._logPrefix()}${tag} +${this._elapsedMs()}ms fr=${this._diagFrames} p=${this.progress.toFixed(3)} k=${this.k.toFixed(2)} j=${this.j.toFixed(2)} par=${describeActor(par)}(${ord.pos}) ov=${this._describeOverlayOrder()} above=${ord.above} vis=${currentActor?.visible} pvis=${currentActor?.get_paint_visibility?.() ?? '?'} map=${currentActor?.is_mapped?.() ?? '?'} op=${op} views=${describeStageViews(currentActor)} tpos=${describeTransformedPos(currentActor)} def=${this._diagDeformCalls}/${this._diagDeformSkipped}`
      );
    }

    const redrawTarget =
      this._overlayContainer?.get_parent?.() ?? currentActor?.get_parent?.();
    redrawTarget?.queue_redraw?.();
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

  /**
   * Deforms a single mesh vertex `v` in actor-local coordinates.
   * Invoked by Clutter on every frame for each `(X_TILES + 1) * (Y_TILES + 1)` vertex.
   *
   * Preconditions:
   * - `w`, `h`, `v.tx`, and `v.ty` must be finite numbers, with `this.window.width > 0`
   *   and `this.window.height > 0`.
   * - At `k === 0 && j === 0`, output `(v.x, v.y)` must equal `(v.tx * w, v.ty * h)`.
   *
   * @param {number} w - Current allocated width of the actor in pixels.
   * @param {number} h - Current allocated height of the actor in pixels.
   * @param {Clutter.Vertex} v - Mutable vertex carrying normalized `(tx, ty)` in [0, 1] and output `(x, y)`.
   */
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
      this._diagDeformSkipped++;
      if (this.ENABLE_LOGGING && !this._diagDeformSkipSample) {
        this._diagDeformSkipSample = `init=${this.initialized} dest=${this._isDestroying} w=${w} h=${h} win=${this.window?.width}x${this.window?.height}`;
      }
      return;
    }

    this._deformSide(v, w / this.window.width, h / this.window.height);
    this._diagDeformCalls++;
    if (this.ENABLE_LOGGING) {
      if (!this._diagDeformFirstSample) {
        this._diagDeformFirstSample = `${fmtInt(w)}x${fmtInt(h)} (${v.tx.toFixed(1)},${v.ty.toFixed(1)})->(${fmtInt(v.x)},${fmtInt(v.y)}) k=${this.k.toFixed(2)} j=${this.j.toFixed(2)}`;
      } else if (
        !this._diagDeformMidSample &&
        (this.k >= 0.5 || this.j > 0.2)
      ) {
        this._diagDeformMidSample = `${fmtInt(w)}x${fmtInt(h)} (${v.tx.toFixed(1)},${v.ty.toFixed(1)})->(${fmtInt(v.x)},${fmtInt(v.y)}) k=${this.k.toFixed(2)} j=${this.j.toFixed(2)}`;
      }
    }
  }

  /**
   * Populates the reusable horizontal primary-axis geometry buffer (for `LEFT`/`RIGHT`).
   *
   * @param {number} borderPrimary - Border offset along `x` relative to window monitor.
   * @returns {DeformGeometry}
   */
  _fillHorizontalGeom(borderPrimary) {
    const g = this._deformGeom;
    g.winPrimary = this.window.x;
    g.winSizePrimary = this.window.width;
    g.winSecondary = this.window.y;
    g.winSizeSecondary = this.window.height;
    g.iconSizePrimary = this.icon.width;
    g.iconSecondary = this.icon.y;
    g.iconSizeSecondary = this.icon.height;
    g.borderPrimary = borderPrimary;
    return g;
  }

  /**
   * Populates the reusable vertical primary-axis geometry buffer (for `TOP`/`BOTTOM`).
   *
   * @param {number} borderPrimary - Border offset along `y` relative to window monitor.
   * @returns {DeformGeometry}
   */
  _fillVerticalGeom(borderPrimary) {
    const g = this._deformGeom;
    g.winPrimary = this.window.y;
    g.winSizePrimary = this.window.height;
    g.winSecondary = this.window.x;
    g.winSizeSecondary = this.window.width;
    g.iconSizePrimary = this.icon.height;
    g.iconSecondary = this.icon.x;
    g.iconSizeSecondary = this.icon.width;
    g.borderPrimary = borderPrimary;
    return g;
  }

  /**
   * Deforms vertex `v` toward a dock icon on the left monitor edge.
   *
   * @param {Clutter.Vertex} v - Vertex to mutate.
   * @param {number} propX - Horizontal scale ratio `w / window.width`.
   * @param {number} propY - Vertical scale ratio `h / window.height`.
   */
  _deformLeft(v, propX, propY) {
    const [outX, outY] = deformNearEdge(
      v.tx,
      v.ty,
      this._fillHorizontalGeom(
        this._borderPrimary ?? this.iconMonitor.x - this.monitor.x
      ),
      this.k,
      this.j,
      this.EFFECT
    );
    v.x = outX * propX;
    v.y = outY * propY;
  }

  /**
   * Deforms vertex `v` toward a dock icon on the top monitor edge.
   *
   * @param {Clutter.Vertex} v - Vertex to mutate.
   * @param {number} propX - Horizontal scale ratio `w / window.width`.
   * @param {number} propY - Vertical scale ratio `h / window.height`.
   */
  _deformTop(v, propX, propY) {
    const [outY, outX] = deformNearEdge(
      v.ty,
      v.tx,
      this._fillVerticalGeom(
        this._borderPrimary ?? this.iconMonitor.y - this.monitor.y
      ),
      this.k,
      this.j,
      this.EFFECT
    );
    v.x = outX * propX;
    v.y = outY * propY;
  }

  /**
   * Deforms vertex `v` toward a dock icon on the right monitor edge.
   *
   * @param {Clutter.Vertex} v - Vertex to mutate.
   * @param {number} propX - Horizontal scale ratio `w / window.width`.
   * @param {number} propY - Vertical scale ratio `h / window.height`.
   */
  _deformRight(v, propX, propY) {
    const [outX, outY] = deformFarEdge(
      v.tx,
      v.ty,
      this._fillHorizontalGeom(
        this._borderPrimary ??
          this.iconMonitor.x + this.iconMonitor.width - this.monitor.x
      ),
      this.k,
      this.j,
      this.EFFECT
    );
    v.x = outX * propX;
    v.y = outY * propY;
  }

  /**
   * Deforms vertex `v` toward a dock icon on the bottom monitor edge.
   *
   * @param {Clutter.Vertex} v - Vertex to mutate.
   * @param {number} propX - Horizontal scale ratio `w / window.width`.
   * @param {number} propY - Vertical scale ratio `h / window.height`.
   */
  _deformBottom(v, propX, propY) {
    const [outY, outX] = deformFarEdge(
      v.ty,
      v.tx,
      this._fillVerticalGeom(
        this._borderPrimary ??
          this.iconMonitor.y + this.iconMonitor.height - this.monitor.y
      ),
      this.k,
      this.j,
      this.EFFECT
    );
    v.x = outX * propX;
    v.y = outY * propY;
  }
}
