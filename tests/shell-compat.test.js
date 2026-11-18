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

import {
  mockState,
  MainMock,
  MockActor,
  MockContainer,
  createMockGioSettings,
} from './helpers/gjs-env.js';

import {
  patchWindowManagerHooks,
  restoreWindowManagerHooks,
  findDashIconForWindow,
} from '../src/utils/shellCompat.js';
import GnomeMagicLampExtension from '../extension.js';

test('shellCompat: patchWindowManagerHooks & restoreWindowManagerHooks degrade safely when private WM methods are missing', () => {
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (msg) => warnings.push(msg);

  try {
    // Missing Main.wm altogether
    assert.doesNotThrow(() => patchWindowManagerHooks(null, true));
    assert.doesNotThrow(() => restoreWindowManagerHooks(null));

    // Main.wm present but private methods removed/renamed in a future GNOME Shell
    const driftedWm = { _shellwm: {} };
    patchWindowManagerHooks(driftedWm, true);

    // Must NOT invent phantom non-restorable stubs when original methods do not exist
    assert.equal(driftedWm._shouldAnimateActor, undefined);
    assert.equal(driftedWm.original_shouldAnimateActor, undefined);
    assert.equal(driftedWm._shellwm.completed_minimize, undefined);
    assert.equal(driftedWm._shellwm.completed_unminimize, undefined);
    assert.ok(warnings.length >= 3);

    assert.doesNotThrow(() => restoreWindowManagerHooks(driftedWm));
  } finally {
    console.warn = origWarn;
  }
});

test('shellCompat: patchWindowManagerHooks preserves `this` binding and stack-based suppression', () => {
  let receivedThis = null;
  let receivedArgs = null;
  const wm = {
    marker: 'wm-instance',
    _shouldAnimateActor(actor, types) {
      receivedThis = this;
      receivedArgs = [actor, types];
      return true;
    },
    _shellwm: {
      completed_minimize: () => {},
      completed_unminimize: () => {},
    },
  };

  patchWindowManagerHooks(wm, false);
  assert.equal(typeof wm.original_shouldAnimateActor, 'function');

  // Normal call outside _minimizeWindow/_unminimizeWindow delegates with `this === wm`
  const result = wm._shouldAnimateActor('actorA', ['map']);
  assert.equal(result, true);
  assert.equal(receivedThis, wm);
  assert.deepEqual(receivedArgs, ['actorA', ['map']]);

  // Call from _minimizeWindow suppresses stock animation
  function _minimizeWindow() {
    return wm._shouldAnimateActor('actorB', ['minimize']);
  }
  assert.equal(_minimizeWindow(), false);

  // Restore restores exact original functions
  restoreWindowManagerHooks(wm);
  assert.equal(wm.original_shouldAnimateActor, null);
  assert.equal(wm._shellwm.original_completed_minimize, null);
  assert.equal(wm._shellwm.original_completed_unminimize, null);
});

test('shellCompat: findDashIconForWindow survives dash._redisplay throws and _dashContainer fallback', () => {
  const metaWindow = {
    get_pid: () => 4242,
  };
  const windowTracker = {
    get_window_app: () => ({ get_id: () => 'org.example.App.desktop' }),
  };

  // Case 1: Missing overview or dash
  assert.equal(
    findDashIconForWindow(null, windowTracker, metaWindow, false),
    null
  );
  assert.equal(
    findDashIconForWindow({}, windowTracker, metaWindow, false),
    null
  );

  // Case 2: _redisplay throws and _dashContainer is used instead of _box
  const overviewWithFallback = {
    dash: {
      _redisplay() {
        throw new Error('Private dash layout error');
      },
      _dashContainer: {
        get_children: () => [
          {
            app: { get_id: () => 'org.example.App.desktop' },
            get_transformed_position: () => [300, 1020],
            get_width: () => 48,
            get_height: () => 48,
          },
        ],
      },
    },
  };

  const icon = findDashIconForWindow(
    overviewWithFallback,
    windowTracker,
    metaWindow,
    false
  );
  assert.deepEqual(icon, { x: 300, y: 1020, width: 48, height: 48 });

  // Case 3: Unrecognized dash structure without _box/_dashContainer
  assert.equal(
    findDashIconForWindow({ dash: {} }, windowTracker, metaWindow, false),
    null
  );
});

test('GnomeMagicLampExtension: survives GNOME Shell private API drift during enable/minimize/disable', () => {
  mockState.reset();
  const origWm = MainMock.wm;
  const origOverview = MainMock.overview;

  // Simulate future shell where _shouldAnimateActor and overview.dash are missing
  MainMock.wm._shouldAnimateActor = undefined;
  MainMock.wm._shellwm.completed_minimize = () => {};
  MainMock.wm._shellwm.completed_unminimize = () => {};

  const ext = new GnomeMagicLampExtension(createMockGioSettings());
  assert.doesNotThrow(() => ext.enable());

  const parent = new MockContainer('window_group');
  const actor = new MockActor({
    parent,
    metaWindow: {
      get_title: () => 'Compat Window',
      get_monitor: () => 0,
      get_icon_geometry: () => [false, null],
    },
  });
  parent.add_child(actor);
  mockState.windowActors = [actor];

  assert.doesNotThrow(() => {
    globalThis.global.window_manager.emit('minimize', actor);
  });
  assert.ok(actor.get_effect('minimize-magic-lamp-effect'));

  assert.doesNotThrow(() => ext.disable());
  assert.equal(actor.get_effect('minimize-magic-lamp-effect'), null);

  MainMock.wm = origWm;
  MainMock.overview = origOverview;
});
