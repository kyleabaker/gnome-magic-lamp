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

import { DEFAULT_SETTINGS } from '../src/settings/data.js';
import GnomeMagicLampExtension from '../extension.js';
import Prefs from '../prefs.js';

const Adw = globalThis.__GJS_MOCKS__.Adw;

test('GnomeMagicLampExtension: enable/disable lifecycle and active effect completion before WM restore (CRIT-02)', () => {
  mockState.reset();
  let completedMinimizeCalls = 0;
  let completedUnminimizeCalls = 0;

  MainMock.wm._shouldAnimateActor = () => true;
  MainMock.wm._shellwm.completed_minimize = () => {
    completedMinimizeCalls++;
  };
  MainMock.wm._shellwm.completed_unminimize = () => {
    completedUnminimizeCalls++;
  };

  const gioSettings = createMockGioSettings();
  const ext = new GnomeMagicLampExtension(gioSettings);
  ext.enable();

  // Verify live ENABLE_LOGGING getter
  assert.equal(ext.ENABLE_LOGGING, false);
  gioSettings.set_boolean('enable-logging', true);
  assert.equal(ext.ENABLE_LOGGING, true);

  // Trigger minimize on an actor
  const windowGroup = new MockContainer('window_group');
  const actor = new MockActor({
    parent: windowGroup,
    metaWindow: {
      get_title: () => 'Test Window',
      get_monitor: () => 0,
      get_icon_geometry: () => [
        true,
        { x: 500, y: 1040, width: 48, height: 48 },
      ],
    },
  });
  windowGroup.add_child(actor);
  mockState.windowActors = [actor];

  globalThis.global.window_manager.emit('minimize', actor);
  assert.ok(actor.get_effect('minimize-magic-lamp-effect'));

  // Disabling the extension while minimize is in-flight MUST invoke original_completed_minimize!
  ext.disable();
  assert.equal(completedMinimizeCalls, 1);
  assert.equal(completedUnminimizeCalls, 0);
  assert.equal(actor.get_effect('minimize-magic-lamp-effect'), null);
  assert.equal(MainMock.wm._shellwm.original_completed_minimize, null);
});

test('GnomeMagicLampExtension: rapid minimize -> unminimize preserves actor visibility (CRIT-02)', () => {
  mockState.reset();
  const gioSettings = createMockGioSettings();
  const ext = new GnomeMagicLampExtension(gioSettings);

  // Simulate Mutter hiding the actor when completed_minimize is invoked
  MainMock.wm._shellwm.completed_minimize = (act) => {
    act.hide();
  };
  MainMock.wm._shellwm.completed_unminimize = () => {};

  ext.enable();

  const windowGroup = new MockContainer('window_group');
  const actor = new MockActor({
    parent: windowGroup,
    metaWindow: {
      get_title: () => 'Rapid Window',
      get_monitor: () => 0,
      get_icon_geometry: () => [false, null],
    },
  });
  windowGroup.add_child(actor);
  mockState.windowActors = [actor];

  // Start minimizing
  globalThis.global.window_manager.emit('minimize', actor);
  assert.ok(actor.get_effect('minimize-magic-lamp-effect'));

  // Immediately unminimize while minimize effect is still running
  globalThis.global.window_manager.emit('unminimize', actor);

  // Minimize effect must be removed, unminimize effect added, AND actor must remain visible!
  assert.equal(actor.get_effect('minimize-magic-lamp-effect'), null);
  assert.ok(actor.get_effect('unminimize-magic-lamp-effect'));
  assert.equal(actor.visible, true);

  ext.disable();
});

test('GnomeMagicLampExtension: rejects unallocated (0, 0) dash icons and falls back cleanly (CRIT-01)', () => {
  mockState.reset();
  const gioSettings = createMockGioSettings();
  const ext = new GnomeMagicLampExtension(gioSettings);
  ext.enable();

  // Case 1: Unallocated dash element at [0, 0] with 0x0 size must NOT fabricate { x: 0, y: 0, width: 48, height: 48 }
  mockState.windowTrackerApp = { get_id: () => 'org.gnome.Terminal.desktop' };
  mockState.dashBox = {
    get_children: () => [
      {
        _delegate: {
          app: { get_id: () => 'org.gnome.Terminal.desktop' },
        },
        get_transformed_position: () => [0, 0],
        get_width: () => 0,
        get_height: () => 0,
      },
    ],
  };

  const wmIcon = { x: 420, y: 1032, width: 48, height: 48 };
  const actor = new MockActor({
    metaWindow: {
      get_title: () => 'Terminal',
      get_pid: () => 1234,
      get_monitor: () => 0,
      get_icon_geometry: () => [true, wmIcon],
    },
  });

  const resolved1 = ext._getIcon(actor);
  assert.deepEqual(resolved1, { x: 420, y: 1032, width: 48, height: 48 });
  assert.notEqual(
    resolved1,
    wmIcon,
    'Should return a plain cloned object, not raw GI struct reference'
  );

  // Case 2: Allocated dash element with real position & dimensions
  mockState.dashBox = {
    get_children: () => [
      {
        _delegate: {
          app: { get_id: () => 'org.gnome.Terminal.desktop' },
        },
        get_transformed_position: () => [640, 1020],
        get_width: () => 52,
        get_height: () => 52,
      },
    ],
  };
  const resolved2 = ext._getIcon(actor);
  assert.deepEqual(resolved2, { x: 640, y: 1020, width: 52, height: 52 });

  // Case 3: No dash match and no icon geometry -> falls back to monitor bottom-center
  mockState.dashBox = null;
  const actorNoIcon = new MockActor({
    metaWindow: {
      get_title: () => 'NoIconWin',
      get_monitor: () => 0,
      get_icon_geometry: () => [false, { x: 0, y: 0, width: 0, height: 0 }],
    },
  });
  const resolved3 = ext._getIcon(actorNoIcon);
  assert.deepEqual(resolved3, { x: 960, y: 1080, width: 0, height: 0 });

  // Case 4: Actor without meta_window
  assert.deepEqual(ext._getIcon({}), { x: 0, y: 0, width: 0, height: 0 });

  ext.disable();
});

test('Prefs: fillPreferencesWindow and Reset button update all settings and Gtk widgets without TypeError (HIGH-01)', () => {
  const gioSettings = createMockGioSettings({
    effect: 'sine',
    duration: 750,
    'ease-out': true,
    'x-tiles': 35,
    'y-tiles': 40,
    'enable-logging': true,
  });

  const prefs = new Prefs(gioSettings);
  const headerBar = new Adw.HeaderBar();
  const contentTree = {
    *[Symbol.iterator]() {
      yield headerBar;
    },
  };

  const pages = [];
  const mockWindow = {
    defaultSize: null,
    set_default_size(w, h) {
      this.defaultSize = [w, h];
    },
    get_content() {
      return contentTree;
    },
    add(page) {
      pages.push(page);
    },
  };

  prefs.fillPreferencesWindow(mockWindow);
  assert.deepEqual(mockWindow.defaultSize, [750, 500]);
  assert.equal(pages.length, 1);
  assert.equal(headerBar.packedStart.length, 1);

  // Verify initial state loaded from settings
  assert.equal(prefs.effectComboBox.get_active_text(), 'sine');
  assert.equal(prefs.durationSlider.get_value(), 750);
  assert.equal(prefs.easeOutSwitch.get_active(), true);
  assert.equal(prefs.xTilesSlider.get_value(), 35);
  assert.equal(prefs.yTilesSlider.get_value(), 40);
  assert.equal(prefs.enableLoggingSwitch.get_active(), true);

  // Click the Reset button and ensure no TypeError is thrown on Gtk.Switch or Gtk.ComboBoxText
  const resetButton = headerBar.packedStart[0];
  assert.doesNotThrow(() => {
    resetButton.emit('clicked');
  });

  // Verify GSettings and all widgets reset to DEFAULT_SETTINGS
  assert.equal(prefs.effectComboBox.get_active_text(), DEFAULT_SETTINGS.EFFECT);
  assert.equal(prefs.durationSlider.get_value(), DEFAULT_SETTINGS.DURATION);
  assert.equal(prefs.easeOutSwitch.get_active(), DEFAULT_SETTINGS.EASE_OUT);
  assert.equal(prefs.xTilesSlider.get_value(), DEFAULT_SETTINGS.X_TILES);
  assert.equal(prefs.yTilesSlider.get_value(), DEFAULT_SETTINGS.Y_TILES);
  assert.equal(
    prefs.enableLoggingSwitch.get_active(),
    DEFAULT_SETTINGS.ENABLE_LOGGING
  );

  // Verify widget change handlers update GSettings
  prefs.durationSlider.set_value(550);
  prefs.durationSlider.emit('value-changed');
  assert.equal(gioSettings.get_double('duration'), 550);

  prefs.easeOutSwitch.set_active(true);
  prefs.easeOutSwitch.emit('state-set');
  assert.equal(gioSettings.get_boolean('ease-out'), true);

  prefs.effectComboBox.set_active(1);
  prefs.effectComboBox.emit('changed');
  assert.equal(gioSettings.get_string('effect'), 'sine');

  // Verify findWidgetByType handles null / non-iterable parent safely
  assert.equal(prefs.findWidgetByType(null, Adw.HeaderBar), null);
  assert.equal(prefs.findWidgetByType(undefined, Adw.HeaderBar), null);
  assert.equal(prefs.findWidgetByType({}, Adw.HeaderBar), null);
});
