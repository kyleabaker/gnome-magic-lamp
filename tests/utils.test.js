/*
 * GNOME Magic Lamp for GNOME Shell
 *
 * Copyright (C) 2025
 *     Kyle Baker <https://github.com/kyleabaker/gnome-magic-lamp>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */
'use strict';

import test from 'node:test';
import assert from 'node:assert/strict';

import { createMockGioSettings } from './helpers/gjs-env.js';
import { easeOutCubic } from '../src/utils/common.js';
import { logger } from '../src/utils/logger.js';
import {
  createSettingsData,
  DEFAULT_SETTINGS,
  EFFECT_OPTIONS,
  SETTING_RANGES,
} from '../src/settings/data.js';

test('easeOutCubic: returns linear clamped progress when disabled', () => {
  assert.equal(easeOutCubic(0, false), 0);
  assert.equal(easeOutCubic(0.25, false), 0.25);
  assert.equal(easeOutCubic(0.5, false), 0.5);
  assert.equal(easeOutCubic(1, false), 1);
});

test('easeOutCubic: applies cubic ease-out curve when enabled', () => {
  assert.equal(easeOutCubic(0, true), 0);
  assert.equal(easeOutCubic(0.5, true), 0.875);
  assert.equal(easeOutCubic(1, true), 1);
});

test('easeOutCubic: fuzzing & boundary resilience for non-finite and out-of-range inputs', () => {
  assert.equal(easeOutCubic(NaN, true), 0);
  assert.equal(easeOutCubic(NaN, false), 0);
  assert.equal(easeOutCubic(Infinity, true), 0);
  assert.equal(easeOutCubic(-Infinity, true), 0);
  assert.equal(easeOutCubic(undefined, true), 0);
  assert.equal(easeOutCubic(-0.5, true), 0);
  assert.equal(easeOutCubic(-100, false), 0);
  assert.equal(easeOutCubic(1.5, true), 1);
  assert.equal(easeOutCubic(999, false), 1);

  // Monotonicity check across [0, 1]
  let prev = 0;
  for (let i = 0; i <= 100; i++) {
    const t = i / 100;
    const val = easeOutCubic(t, true);
    assert.ok(Number.isFinite(val));
    assert.ok(val >= 0 && val <= 1);
    assert.ok(val >= prev);
    prev = val;
  }
});

test('logger: respects isEnabled flag and formats error with/without exception', () => {
  const captured = {
    log: [],
    debug: [],
    info: [],
    warn: [],
    error: [],
  };

  const orig = {
    log: console.log,
    debug: console.debug,
    info: console.info,
    warn: console.warn,
    error: console.error,
  };

  console.log = (msg) => captured.log.push(msg);
  console.debug = (msg) => captured.debug.push(msg);
  console.info = (msg) => captured.info.push(msg);
  console.warn = (msg) => captured.warn.push(msg);
  console.error = (msg) => captured.error.push(msg);

  try {
    logger.log(false, 'hidden');
    logger.debug(false, 'hidden');
    logger.info(false, 'hidden');
    logger.warn(false, 'hidden');
    logger.error(false, 'hidden', new Error('ignored'));

    assert.equal(captured.log.length, 0);
    assert.equal(captured.debug.length, 0);
    assert.equal(captured.info.length, 0);
    assert.equal(captured.warn.length, 0);
    assert.equal(captured.error.length, 0);

    logger.log(true, 'hello');
    logger.debug(true, 'dbg');
    logger.info(true, 'inf');
    logger.warn(true, 'wrn');
    logger.error(true, 'err without exception');
    logger.error(true, 'err with exception', 'Boom');

    assert.equal(captured.log[0], '[GnomeMagicLamp] hello');
    assert.equal(captured.debug[0], '[GnomeMagicLamp] dbg');
    assert.equal(captured.info[0], '[GnomeMagicLamp] inf');
    assert.equal(captured.warn[0], '[GnomeMagicLamp] wrn');
    assert.equal(captured.error[0], '[GnomeMagicLamp] err without exception');
    assert.ok(!captured.error[0].includes('null'));
    assert.equal(
      captured.error[1],
      '[GnomeMagicLamp] err with exception:\nBoom'
    );

    // HIGH-06: Control characters (CR/LF/NUL/ESC/C1) stripped and long payloads capped
    // eslint-disable-next-line no-control-regex
    const controlCharRe = /[\u0000-\u001f\u007f-\u009f]/;
    logger.log(true, 'line1\nline2\r\x1b[31mred\0\u0085tail');
    assert.ok(!controlCharRe.test(captured.log[1]));
    assert.ok(captured.log[1].includes('line1 line2'));

    logger.error(true, 'bad\nmsg', 'exc\r\n\x1b[2Jboom');
    const [errHeader, errDetail] = captured.error[2].split(':\n');
    assert.ok(!controlCharRe.test(errHeader));
    assert.ok(!controlCharRe.test(errDetail));

    logger.warn(true, 'x'.repeat(500));
    assert.equal(captured.warn[1].length, '[GnomeMagicLamp] '.length + 256);
  } finally {
    Object.assign(console, orig);
  }
});

test('createSettingsData: reads and writes all GSettings types and handles null settings safely', () => {
  const gioSettings = createMockGioSettings();
  const data = createSettingsData(gioSettings);

  assert.equal(data.EFFECT.get(), DEFAULT_SETTINGS.EFFECT);
  assert.equal(data.DURATION.get(), DEFAULT_SETTINGS.DURATION);
  assert.equal(data.EASE_OUT.get(), DEFAULT_SETTINGS.EASE_OUT);
  assert.equal(data.X_TILES.get(), DEFAULT_SETTINGS.X_TILES);
  assert.equal(data.Y_TILES.get(), DEFAULT_SETTINGS.Y_TILES);
  assert.equal(data.ENABLE_LOGGING.get(), DEFAULT_SETTINGS.ENABLE_LOGGING);

  data.EFFECT.set('sine');
  data.DURATION.set(600);
  data.EASE_OUT.set(true);
  data.X_TILES.set(30);
  data.Y_TILES.set(35);
  data.ENABLE_LOGGING.set(true);

  assert.equal(data.EFFECT.get(), 'sine');
  assert.equal(data.DURATION.get(), 600);
  assert.equal(data.EASE_OUT.get(), true);
  assert.equal(data.X_TILES.get(), 30);
  assert.equal(data.Y_TILES.get(), 35);
  assert.equal(data.ENABLE_LOGGING.get(), true);

  // Null/missing settings resilience and NaN/undefined guards
  const fallbackData = createSettingsData(null);
  assert.equal(fallbackData.EFFECT.get(), DEFAULT_SETTINGS.EFFECT);
  assert.equal(fallbackData.DURATION.get(), DEFAULT_SETTINGS.DURATION);
  assert.doesNotThrow(() => fallbackData.DURATION.set(500));

  data.DURATION.set(NaN);
  assert.equal(data.DURATION.get(), DEFAULT_SETTINGS.DURATION);
  data.DURATION.set(999999);
  assert.equal(data.DURATION.get(), SETTING_RANGES.DURATION.max);
  data.DURATION.set(-50);
  assert.equal(data.DURATION.get(), SETTING_RANGES.DURATION.min);
  data.DURATION.set(true);
  assert.equal(data.DURATION.get(), DEFAULT_SETTINGS.DURATION);
  data.DURATION.set('   ');
  assert.equal(data.DURATION.get(), DEFAULT_SETTINGS.DURATION);

  data.EFFECT.set(undefined);
  assert.equal(data.EFFECT.get(), DEFAULT_SETTINGS.EFFECT);
  data.EFFECT.set('invalid\0choice');
  assert.equal(data.EFFECT.get(), DEFAULT_SETTINGS.EFFECT);

  assert.deepEqual(EFFECT_OPTIONS, ['default', 'sine']);
  assert.equal(SETTING_RANGES.DURATION.min, 100);
  assert.equal(SETTING_RANGES.X_TILES.min, 3);
});
