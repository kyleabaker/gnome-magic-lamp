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
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  mockState,
  MainMock,
  MockActor,
  MockContainer,
  createMockGioSettings,
} from './helpers/gjs-env.js';

import { DEFAULT_SETTINGS, EFFECT_OPTIONS } from '../src/settings/data.js';
import GnomeMagicLampExtension from '../extension.js';
import Prefs from '../prefs.js';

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

test('GnomeMagicLampExtension: rapid unminimize -> minimize does not re-trigger meta_window.unminimize (CRIT-01)', () => {
  mockState.reset();
  let metaUnminimizeCalls = 0;
  let completedUnminimizeCalls = 0;

  MainMock.wm._shellwm.completed_minimize = () => {};
  MainMock.wm._shellwm.completed_unminimize = () => {
    completedUnminimizeCalls++;
  };

  const ext = new GnomeMagicLampExtension(createMockGioSettings());
  ext.enable();

  const windowGroup = new MockContainer('window_group');
  const actor = new MockActor({
    parent: windowGroup,
    metaWindow: {
      get_title: () => 'Flip Flop Window',
      get_monitor: () => 0,
      get_icon_geometry: () => [false, null],
      minimized: true,
      unminimize: () => {
        metaUnminimizeCalls++;
      },
    },
  });
  windowGroup.add_child(actor);
  mockState.windowActors = [actor];

  globalThis.global.window_manager.emit('unminimize', actor);
  assert.ok(actor.get_effect('unminimize-magic-lamp-effect'));

  // Re-minimize while unminimize animation is in-flight
  globalThis.global.window_manager.emit('minimize', actor);
  assert.equal(actor.get_effect('unminimize-magic-lamp-effect'), null);
  assert.ok(actor.get_effect('minimize-magic-lamp-effect'));
  assert.equal(metaUnminimizeCalls, 0);
  assert.equal(completedUnminimizeCalls, 1);

  ext.disable();
});

test('GnomeMagicLampExtension: overview fast-path & effect attachment error invoke WM completion fallback', () => {
  mockState.reset();
  let completedMinimizeCalls = 0;
  let completedUnminimizeCalls = 0;

  MainMock.wm._shellwm.completed_minimize = () => {
    completedMinimizeCalls++;
  };
  MainMock.wm._shellwm.completed_unminimize = () => {
    completedUnminimizeCalls++;
  };

  const ext = new GnomeMagicLampExtension(createMockGioSettings());
  ext.enable();

  const actor = new MockActor({
    parent: new MockContainer('window_group'),
    metaWindow: {
      get_title: () => 'Overview Window',
      get_monitor: () => 0,
      get_icon_geometry: () => [false, null],
    },
  });

  // Overview visible fast-path
  mockState.overviewVisible = true;
  globalThis.global.window_manager.emit('minimize', actor);
  globalThis.global.window_manager.emit('unminimize', actor);
  assert.equal(completedMinimizeCalls, 1);
  assert.equal(completedUnminimizeCalls, 1);

  // Attachment error fallback
  mockState.overviewVisible = false;
  actor.add_effect_with_name = () => {
    throw new Error('Simulated Clutter failure');
  };
  assert.doesNotThrow(() => {
    globalThis.global.window_manager.emit('minimize', actor);
  });
  assert.equal(completedMinimizeCalls, 2);

  ext.disable();
});

test('GnomeMagicLampExtension: prioritizes meta_window.get_icon_geometry() over Overview Dash and falls back cleanly (LOW-01)', () => {
  mockState.reset();
  const gioSettings = createMockGioSettings();
  const ext = new GnomeMagicLampExtension(gioSettings);
  ext.enable();

  // Case 1: Native meta_window.get_icon_geometry() takes precedence over hidden Overview Dash
  mockState.windowTrackerApp = { get_id: () => 'org.gnome.Terminal.desktop' };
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

  const wmIcon = { x: 420, y: 1032, width: 48, height: 48 };
  const actorWithWmIcon = new MockActor({
    metaWindow: {
      get_wm_class: () => 'Terminal',
      get_pid: () => 1234,
      get_monitor: () => 0,
      get_icon_geometry: () => [true, wmIcon],
    },
  });

  const resolved1 = ext._getIcon(actorWithWmIcon);
  assert.deepEqual(resolved1, { x: 420, y: 1032, width: 48, height: 48 });
  assert.notEqual(
    resolved1,
    wmIcon,
    'Should return a plain cloned object, not raw GI struct reference'
  );

  // Case 2: When get_icon_geometry() is unavailable, falls back to allocated Overview Dash icon
  const actorWithoutWmIcon = new MockActor({
    metaWindow: {
      get_wm_class: () => 'Terminal',
      get_pid: () => 1234,
      get_monitor: () => 0,
      get_icon_geometry: () => [false, null],
    },
  });
  const resolved2 = ext._getIcon(actorWithoutWmIcon);
  assert.deepEqual(resolved2, { x: 640, y: 1020, width: 52, height: 52 });

  // Case 2b: Unallocated dash element at [0, 0] with 0x0 size is rejected -> falls back to monitor bottom-center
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
  assert.deepEqual(ext._getIcon(actorWithoutWmIcon), {
    x: 960,
    y: 1080,
    width: 0,
    height: 0,
  });

  // Case 3: No dash match and no icon geometry -> falls back to monitor bottom-center
  mockState.dashBox = null;
  const actorNoIcon = new MockActor({
    metaWindow: {
      get_wm_class: () => 'NoIconWin',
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

test('GnomeMagicLampExtension: disable() guarantees WM restore and skips meta_window.unminimize on teardown faults (HIGH-01)', () => {
  mockState.reset();
  let metaUnminimizeCalls = 0;
  let completedUnminimizeCalls = 0;

  MainMock.wm._shouldAnimateActor = () => true;
  MainMock.wm._shellwm.completed_minimize = () => {};
  MainMock.wm._shellwm.completed_unminimize = () => {
    completedUnminimizeCalls++;
  };

  const ext = new GnomeMagicLampExtension(createMockGioSettings());
  ext.enable();

  const windowGroup = new MockContainer('window_group');
  const throwingActor = new MockActor({
    parent: windowGroup,
    metaWindow: {
      get_title: () => 'Faulty Window',
      get_monitor: () => 0,
      get_icon_geometry: () => [false, null],
      minimized: true,
      unminimize: () => {
        metaUnminimizeCalls++;
        throw new Error('Window is unmanaging');
      },
    },
  });
  windowGroup.add_child(throwingActor);
  mockState.windowActors = [throwingActor];

  globalThis.global.window_manager.emit('unminimize', throwingActor);
  const effect = throwingActor.get_effect('unminimize-magic-lamp-effect');
  assert.ok(effect);

  // Also simulate a second actor throwing inside get_effect during disable()
  const brokenActor = {
    get_effect() {
      throw new Error('Disposed GObject');
    },
  };
  mockState.windowActors = [brokenActor, throwingActor];

  assert.doesNotThrow(() => ext.disable());
  assert.equal(metaUnminimizeCalls, 0);
  assert.equal(completedUnminimizeCalls, 1);
  assert.equal(MainMock.wm.original_shouldAnimateActor, null);
  assert.equal(MainMock.wm._shellwm.original_completed_minimize, null);
  assert.equal(MainMock.wm._shellwm.original_completed_unminimize, null);
  assert.equal(ext.settingsData, null);
});

test('GnomeMagicLampExtension: enforces modal, accessibility enable-animations, and active workspace boundaries (CRIT-01)', () => {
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

  const ext = new GnomeMagicLampExtension(createMockGioSettings());
  ext.enable();

  const activeWs = { id: 'ws-1' };
  mockState.activeWorkspace = activeWs;

  const makeActor = (onActiveWorkspace = true) => {
    const parent = new MockContainer('window_group');
    const actor = new MockActor({
      parent,
      metaWindow: {
        get_title: () => 'Boundary Window',
        get_monitor: () => 0,
        get_icon_geometry: () => [false, null],
        is_on_all_workspaces: () => false,
        located_on_workspace: (ws) => onActiveWorkspace && ws === activeWs,
      },
    });
    parent.add_child(actor);
    return actor;
  };

  const ActionMode = globalThis.__GJS_MOCKS__.Shell.ActionMode;

  // 1. Privileged system modal dialog blocks animation
  mockState.modalCount = 1;
  mockState.actionMode = ActionMode.SYSTEM_MODAL;
  const modalActor = makeActor(true);
  globalThis.global.window_manager.emit('minimize', modalActor);
  assert.equal(modalActor.get_effect('minimize-magic-lamp-effect'), null);
  assert.equal(completedMinimizeCalls, 1);

  // 1b. Benign UI grab (e.g. dock popup/preview with modalCount=1) still animates
  mockState.modalCount = 1;
  mockState.actionMode = ActionMode.POPUP;
  const dockUnminActor = makeActor(true);
  globalThis.global.window_manager.emit('unminimize', dockUnminActor);
  assert.ok(dockUnminActor.get_effect('unminimize-magic-lamp-effect'));
  dockUnminActor.get_effect('unminimize-magic-lamp-effect').destroy();
  assert.equal(completedUnminimizeCalls, 1);
  mockState.modalCount = 0;
  mockState.actionMode = ActionMode.NORMAL;

  // 2. Accessibility enable-animations=false blocks animation
  mockState.animationsEnabled = false;
  const a11yActor = makeActor(true);
  globalThis.global.window_manager.emit('unminimize', a11yActor);
  assert.equal(a11yActor.get_effect('unminimize-magic-lamp-effect'), null);
  assert.equal(completedUnminimizeCalls, 2);
  mockState.animationsEnabled = true;

  // 3. Inactive workspace window skips animation and is not shown onto active screen
  const inactiveActor = makeActor(false);
  inactiveActor.hide();
  globalThis.global.window_manager.emit('unminimize', inactiveActor);
  assert.equal(inactiveActor.get_effect('unminimize-magic-lamp-effect'), null);
  assert.equal(inactiveActor.visible, false);
  assert.equal(completedUnminimizeCalls, 3);

  ext.disable();
});

test('GnomeMagicLampExtension: prevents double WM completion on mid-attach vfunc_set_actor failure (HIGH-03)', () => {
  mockState.reset();
  let completedMinimizeCalls = 0;

  MainMock.wm._shouldAnimateActor = () => true;
  MainMock.wm._shellwm.completed_minimize = () => {
    completedMinimizeCalls++;
  };
  MainMock.wm._shellwm.completed_unminimize = () => {};

  const ext = new GnomeMagicLampExtension(createMockGioSettings());
  ext.enable();

  const parent = new MockContainer('window_group');
  const actor = new MockActor({
    parent,
    metaWindow: {
      get_title: () => 'Mid-Attach Fail Window',
      get_monitor: () => 0,
      get_icon_geometry: () => [false, null],
    },
  });
  parent.add_child(actor);

  // Throw inside vfunc_set_actor AFTER super.vfunc_set_actor(actor) binds actor
  const origAddEffect = actor.add_effect_with_name.bind(actor);
  actor.add_effect_with_name = (name, effect) => {
    effect.set_n_tiles = () => {
      throw new Error('Simulated set_n_tiles failure');
    };
    origAddEffect(name, effect);
  };

  assert.doesNotThrow(() => {
    globalThis.global.window_manager.emit('minimize', actor);
  });
  assert.equal(completedMinimizeCalls, 1);

  ext.disable();
});

test('GnomeMagicLampExtension: kill-window-effects removes active effect without calling meta_window.unminimize (HIGH-04)', () => {
  mockState.reset();
  let metaUnminimizeCalls = 0;
  let completedUnminimizeCalls = 0;

  MainMock.wm._shouldAnimateActor = () => true;
  MainMock.wm._shellwm.completed_minimize = () => {};
  MainMock.wm._shellwm.completed_unminimize = () => {
    completedUnminimizeCalls++;
  };

  const ext = new GnomeMagicLampExtension(createMockGioSettings());
  ext.enable();

  const parent = new MockContainer('window_group');
  const actor = new MockActor({
    parent,
    metaWindow: {
      get_title: () => 'Killed Effect Window',
      get_monitor: () => 0,
      get_icon_geometry: () => [false, null],
      minimized: true,
      unminimize: () => {
        metaUnminimizeCalls++;
      },
    },
  });
  parent.add_child(actor);

  globalThis.global.window_manager.emit('unminimize', actor);
  assert.ok(actor.get_effect('unminimize-magic-lamp-effect'));

  globalThis.global.window_manager.emit('kill-window-effects', actor);
  assert.equal(actor.get_effect('unminimize-magic-lamp-effect'), null);
  assert.equal(actor.get_parent(), parent);
  assert.equal(metaUnminimizeCalls, 0);
  assert.equal(completedUnminimizeCalls, 1);

  ext.disable();
});

test('GnomeMagicLampExtension: enforces MAX_CONCURRENT_EFFECTS cap and falls back cleanly on burst floods (HIGH-02)', () => {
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

  const ext = new GnomeMagicLampExtension(createMockGioSettings());
  ext.enable();

  const actors = [];
  for (let i = 0; i < 8; i++) {
    const parent = new MockContainer('window_group');
    const actor = new MockActor({
      parent,
      metaWindow: {
        get_wm_class: () => `App${i}`,
        get_monitor: () => 0,
        get_icon_geometry: () => [false, null],
      },
    });
    parent.add_child(actor);
    actors.push(actor);
  }
  mockState.windowActors = actors;

  // First 6 transitions attach active effects
  for (let i = 0; i < 6; i++) {
    globalThis.global.window_manager.emit('minimize', actors[i]);
    assert.ok(actors[i].get_effect('minimize-magic-lamp-effect'));
  }
  assert.equal(completedMinimizeCalls, 0);

  // 7th concurrent minimize hits concurrency cap and completes via fallback
  globalThis.global.window_manager.emit('minimize', actors[6]);
  assert.equal(actors[6].get_effect('minimize-magic-lamp-effect'), null);
  assert.equal(completedMinimizeCalls, 1);

  // 8th concurrent unminimize hits concurrency cap, shows actor, and completes via fallback
  actors[7].hide();
  globalThis.global.window_manager.emit('unminimize', actors[7]);
  assert.equal(actors[7].get_effect('unminimize-magic-lamp-effect'), null);
  assert.equal(actors[7].visible, true);
  assert.equal(completedUnminimizeCalls, 1);

  // Once one active effect finishes, a new effect can attach again
  actors[0].get_effect('minimize-magic-lamp-effect').destroy();
  assert.equal(completedMinimizeCalls, 2);

  globalThis.global.window_manager.emit('minimize', actors[6]);
  assert.ok(actors[6].get_effect('minimize-magic-lamp-effect'));

  ext.disable();
});

test('GnomeMagicLampExtension: _getIcon logs wm_class instead of sensitive window titles (HIGH-06)', () => {
  mockState.reset();
  const captured = [];
  const origLog = console.log;
  console.log = (msg) => captured.push(msg);

  try {
    const gioSettings = createMockGioSettings({ 'enable-logging': true });
    const ext = new GnomeMagicLampExtension(gioSettings);
    ext.enable();

    let titleReadCount = 0;
    const actor = new MockActor({
      metaWindow: {
        get_title: () => {
          titleReadCount++;
          return 'Secret Bank Password\n\x1b[31mForged';
        },
        get_wm_class: () => 'org.gnome.Browser\n\x1b[31mClass',
        get_monitor: () => 0,
        get_icon_geometry: () => [
          true,
          { x: 100, y: 1030, width: 48, height: 48 },
        ],
      },
    });

    ext._getIcon(actor);
    assert.equal(titleReadCount, 0);
    assert.ok(
      captured.some(
        (line) =>
          line.includes('org.gnome.Browser') &&
          !line.includes('Secret Bank Password') &&
          !line.includes('\n') &&
          !line.includes('\x1b')
      )
    );

    ext.disable();
  } finally {
    console.log = origLog;
  }
});

test('Prefs: fillPreferencesWindow uses Adw.ComboRow, Adw.SwitchRow, Gio.Settings.bind, retains no GTK widgets, and syncs/resets cleanly (MED-06)', () => {
  const { Adw, Gtk } = globalThis.__GJS_MOCKS__;
  const gioSettings = createMockGioSettings({
    effect: 'sine',
    duration: 750,
    'ease-out': true,
    'x-tiles': 35,
    'y-tiles': 40,
    'enable-logging': true,
  });

  const prefs = new Prefs(gioSettings);
  const pages = [];
  const closeHandlers = [];
  const mockWindow = {
    defaultSize: null,
    set_default_size(w, h) {
      this.defaultSize = [w, h];
    },
    connect(sig, cb) {
      if (sig === 'close-request') closeHandlers.push(cb);
      return closeHandlers.length;
    },
    add(page) {
      pages.push(page);
    },
  };

  const controls = prefs.fillPreferencesWindow(mockWindow);
  assert.deepEqual(mockWindow.defaultSize, [750, 500]);
  assert.equal(pages.length, 1);

  // Must use Libadwaita ComboRow and SwitchRow widgets
  assert.ok(controls.effectComboRow instanceof Adw.ComboRow);
  assert.ok(controls.easeOutSwitch instanceof Adw.SwitchRow);
  assert.ok(controls.enableLoggingSwitch instanceof Adw.SwitchRow);

  // Must NOT retain GTK widgets as properties on the ExtensionPreferences instance
  assert.equal(prefs.effectComboBox, undefined);
  assert.equal(prefs.durationSlider, undefined);
  assert.equal(prefs.easeOutSwitch, undefined);
  assert.equal(prefs.xTilesSlider, undefined);
  assert.equal(prefs.yTilesSlider, undefined);
  assert.equal(prefs.enableLoggingSwitch, undefined);

  // Verify initial state loaded from settings via Gio.Settings.bind and ComboRow
  assert.equal(EFFECT_OPTIONS[controls.effectComboRow.get_selected()], 'sine');
  assert.equal(controls.durationSlider.get_value(), 750);
  assert.equal(controls.easeOutSwitch.get_active(), true);
  assert.equal(controls.xTilesSlider.get_value(), 35);
  assert.equal(controls.yTilesSlider.get_value(), 40);
  assert.equal(controls.enableLoggingSwitch.get_active(), true);

  // Verify Diagnostics group at the bottom contains logging and reset rows
  assert.equal(pages[0].groups.length, 3);
  const diagnosticsGroup = pages[0].groups[2];
  assert.equal(diagnosticsGroup.title, 'Diagnostics');
  assert.equal(diagnosticsGroup.rows.length, 2);

  const [loggingRow, resetRow] = diagnosticsGroup.rows;
  assert.equal(loggingRow, controls.enableLoggingSwitch);
  assert.equal(loggingRow.title, 'Enable Logging');
  assert.equal(
    loggingRow.subtitle,
    'Write verbose debug logs to the GNOME Shell journal.'
  );

  assert.ok(resetRow instanceof Adw.ActionRow);
  assert.equal(resetRow.title, 'Restore Default Configuration');
  assert.equal(
    resetRow.subtitle,
    'Reset all animation, tile resolution, and logging preferences to their defaults.'
  );
  const resetButton = resetRow.suffixes[0];
  assert.equal(resetButton.label, 'Reset to Defaults');
  assert.equal(resetButton.valign, Gtk.Align.CENTER);
  assert.ok(resetButton.cssClasses.includes('destructive-action'));
  assert.equal(resetRow.activatableWidget, resetButton);
  assert.doesNotThrow(() => {
    resetButton.emit('clicked');
  });

  // Verify GSettings and all widgets reset to DEFAULT_SETTINGS via schema key reset
  assert.equal(
    EFFECT_OPTIONS[controls.effectComboRow.get_selected()],
    DEFAULT_SETTINGS.EFFECT
  );
  assert.equal(controls.durationSlider.get_value(), DEFAULT_SETTINGS.DURATION);
  assert.equal(controls.easeOutSwitch.get_active(), DEFAULT_SETTINGS.EASE_OUT);
  assert.equal(controls.xTilesSlider.get_value(), DEFAULT_SETTINGS.X_TILES);
  assert.equal(controls.yTilesSlider.get_value(), DEFAULT_SETTINGS.Y_TILES);
  assert.equal(
    controls.enableLoggingSwitch.get_active(),
    DEFAULT_SETTINGS.ENABLE_LOGGING
  );

  // Verify widget changes propagate bidirectionally via Gio.Settings.bind & notify::selected
  controls.durationSlider.set_value(550);
  assert.equal(gioSettings.get_double('duration'), 550);

  controls.easeOutSwitch.set_active(true);
  assert.equal(gioSettings.get_boolean('ease-out'), true);

  controls.effectComboRow.set_selected(1);
  controls.effectComboRow.emit('notify::selected');
  assert.equal(gioSettings.get_string('effect'), 'sine');

  // Verify external GSettings changes sync controls automatically and close-request disconnects listener
  gioSettings.set_double('duration', 625);
  assert.equal(controls.durationSlider.get_value(), 625);
  gioSettings.set_boolean('enable-logging', true);
  assert.equal(controls.enableLoggingSwitch.get_active(), true);
  gioSettings.set_string('effect', 'default');
  assert.equal(controls.effectComboRow.get_selected(), 0);

  assert.equal(gioSettings.signalCount, 1);
  assert.equal(closeHandlers.length, 1);
  closeHandlers[0]();
  assert.equal(gioSettings.signalCount, 0);

  // Unrecognized effect falls back to first option instead of -1
  const badPrefs = new Prefs(createMockGioSettings({ effect: 'unknown' }));
  const badWindow = {
    set_default_size() {},
    add() {},
  };
  const badControls = badPrefs.fillPreferencesWindow(badWindow);
  assert.equal(
    EFFECT_OPTIONS[badControls.effectComboRow.get_selected()],
    'default'
  );
});

test('GnomeMagicLampExtension: switch-workspace aborts non-sticky active effects while keeping sticky ones', () => {
  mockState.reset();
  let completedMin = 0;
  let completedUnmin = 0;
  let stickyUnminCalls = 0;
  let normalUnminCalls = 0;

  MainMock.wm._shouldAnimateActor = () => true;
  MainMock.wm._shellwm.completed_minimize = () => {
    completedMin++;
  };
  MainMock.wm._shellwm.completed_unminimize = () => {
    completedUnmin++;
  };

  const ext = new GnomeMagicLampExtension(createMockGioSettings());
  ext.enable();

  const windowGroup = globalThis.global.window_group;
  const normalActor = new MockActor({
    parent: windowGroup,
    metaWindow: {
      get_monitor: () => 0,
      get_icon_geometry: () => [false, null],
      is_on_all_workspaces: () => false,
      minimized: true,
      unminimize: () => {
        normalUnminCalls++;
      },
    },
  });
  const stickyActor = new MockActor({
    parent: windowGroup,
    metaWindow: {
      get_monitor: () => 0,
      get_icon_geometry: () => [false, null],
      is_on_all_workspaces: () => true,
      minimized: false,
      unminimize: () => {
        stickyUnminCalls++;
      },
    },
  });
  windowGroup.add_child(normalActor);
  windowGroup.add_child(stickyActor);

  globalThis.global.window_manager.emit('unminimize', normalActor);
  globalThis.global.window_manager.emit('minimize', stickyActor);
  assert.ok(normalActor.get_effect('unminimize-magic-lamp-effect'));
  assert.ok(stickyActor.get_effect('minimize-magic-lamp-effect'));

  // Same-workspace signal does not abort active effects
  globalThis.global.window_manager.emit('switch-workspace', 0, 0, 0);
  assert.ok(normalActor.get_effect('unminimize-magic-lamp-effect'));
  assert.ok(stickyActor.get_effect('minimize-magic-lamp-effect'));

  // Switching workspaces aborts non-sticky effect (without meta_window.unminimize) & keeps sticky effect
  globalThis.global.window_manager.emit('switch-workspace', 0, 1, -4);
  assert.equal(normalActor.get_effect('unminimize-magic-lamp-effect'), null);
  assert.equal(normalActor.get_parent(), windowGroup);
  assert.equal(normalUnminCalls, 0);
  assert.equal(completedUnmin, 1);
  assert.ok(stickyActor.get_effect('minimize-magic-lamp-effect'));
  assert.equal(completedMin, 0);

  ext.disable();
  assert.equal(completedMin, 1);
  assert.equal(stickyUnminCalls, 0);
});

test('GnomeMagicLampExtension: suppresses animations under reduced-motion, missing texture, or zero/invalid size', () => {
  mockState.reset();
  let completedMin = 0;
  let completedUnmin = 0;

  MainMock.wm._shouldAnimateActor = () => true;
  MainMock.wm._shellwm.completed_minimize = () => {
    completedMin++;
  };
  MainMock.wm._shellwm.completed_unminimize = () => {
    completedUnmin++;
  };

  const ext = new GnomeMagicLampExtension(createMockGioSettings());
  ext.enable();

  const windowGroup = globalThis.global.window_group;
  const makeActor = (overrides = {}) => {
    const actor = new MockActor({
      parent: windowGroup,
      metaWindow: {
        get_monitor: () => 0,
        get_icon_geometry: () => [false, null],
      },
      ...overrides,
    });
    windowGroup.add_child(actor);
    return actor;
  };

  // 1. St.ReducedMotion.REDUCE suppresses animation and completes immediately
  mockState.reducedMotion = globalThis.__GJS_MOCKS__.St.ReducedMotion.REDUCE;
  const rmActor = makeActor();
  rmActor.visible = false;
  globalThis.global.window_manager.emit('unminimize', rmActor);
  assert.equal(rmActor.get_effect('unminimize-magic-lamp-effect'), null);
  assert.equal(rmActor.visible, true);
  assert.equal(completedUnmin, 1);
  mockState.reducedMotion =
    globalThis.__GJS_MOCKS__.St.ReducedMotion.NO_PREFERENCE;

  // 2. Null get_texture() suppresses animation and completes immediately
  const noTexActor = makeActor();
  noTexActor.get_texture = () => null;
  globalThis.global.window_manager.emit('minimize', noTexActor);
  assert.equal(noTexActor.get_effect('minimize-magic-lamp-effect'), null);
  assert.equal(completedMin, 1);

  // 3. Zero width/height or non-array get_size() suppresses animation
  const zeroSizeActor = makeActor({ width: 0, height: 600 });
  globalThis.global.window_manager.emit('minimize', zeroSizeActor);
  assert.equal(zeroSizeActor.get_effect('minimize-magic-lamp-effect'), null);
  assert.equal(completedMin, 2);

  const badSizeActor = makeActor();
  badSizeActor.get_size = () => ({ bad: true });
  globalThis.global.window_manager.emit('minimize', badSizeActor);
  assert.equal(badSizeActor.get_effect('minimize-magic-lamp-effect'), null);
  assert.equal(completedMin, 3);

  // 4. Valid texture & size animates normally
  const okActor = makeActor();
  okActor.get_texture = () => ({});
  globalThis.global.window_manager.emit('minimize', okActor);
  assert.ok(okActor.get_effect('minimize-magic-lamp-effect'));

  ext.disable();
  assert.equal(completedMin, 4);
});
