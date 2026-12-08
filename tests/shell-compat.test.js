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

import {
  completeWindowManagerMinimize,
  completeWindowManagerTransition,
  completeWindowManagerUnminimize,
  isPrivilegedModalActive,
  patchWindowManagerHooks,
  resolveMonitorForWindow,
  restoreWindowManagerHooks,
  findDashIconForWindow,
} from '../src/utils/shellCompat.js';
import GnomeMagicLampExtension from '../extension.js';

test('shellCompat: patchWindowManagerHooks & restoreWindowManagerHooks are atomic when private WM methods are missing (HIGH-05)', () => {
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (msg) => warnings.push(msg);

  try {
    // Missing Main.wm altogether
    assert.equal(patchWindowManagerHooks(null, true), false);
    assert.doesNotThrow(() => restoreWindowManagerHooks(null));

    // Main.wm present but private methods removed/renamed in a future GNOME Shell
    const driftedWm = { _shellwm: {} };
    assert.equal(patchWindowManagerHooks(driftedWm, true), false);

    // Must NOT invent phantom non-restorable stubs when original methods do not exist
    assert.equal(driftedWm._shouldAnimateActor, undefined);
    assert.equal(driftedWm.original_shouldAnimateActor, undefined);
    assert.equal(driftedWm._shellwm.completed_minimize, undefined);
    assert.equal(driftedWm._shellwm.completed_unminimize, undefined);

    // Partial availability: _shouldAnimateActor missing must NOT patch completed_minimize/unminimize
    const origMin = () => {};
    const origUnmin = () => {};
    const partialWm = {
      _shouldAnimateActor: undefined,
      _shellwm: {
        completed_minimize: origMin,
        completed_unminimize: origUnmin,
      },
    };
    assert.equal(patchWindowManagerHooks(partialWm, true), false);
    assert.equal(partialWm._shellwm.completed_minimize, origMin);
    assert.equal(partialWm._shellwm.completed_unminimize, origUnmin);
    assert.equal(partialWm._shellwm.original_completed_minimize, undefined);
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

  // Call from _minimizeWindow and _unminimizeWindow suppresses stock animation
  function _minimizeWindow() {
    return wm._shouldAnimateActor('actorB', ['minimize']);
  }
  function _unminimizeWindow() {
    return wm._shouldAnimateActor('actorC', ['unminimize']);
  }
  function my_minimizeWindowHelper() {
    return wm._shouldAnimateActor('actorD', ['map']);
  }
  const fakeWindowManager = {
    _minimizeWindow() {
      return wm._shouldAnimateActor('actorE', ['minimize']);
    },
    _unminimizeWindow() {
      return wm._shouldAnimateActor('actorF', ['unminimize']);
    },
    other_minimizeWindow() {
      return wm._shouldAnimateActor('actorG', ['map']);
    },
  };
  assert.equal(_minimizeWindow(), false);
  assert.equal(_unminimizeWindow(), false);
  assert.equal(fakeWindowManager._minimizeWindow(), false);
  assert.equal(fakeWindowManager._unminimizeWindow(), false);
  // Substring caller name must NOT falsely trigger suppression (MED-02)
  assert.equal(my_minimizeWindowHelper(), true);
  assert.equal(fakeWindowManager.other_minimizeWindow(), true);

  // Restore restores exact original functions
  restoreWindowManagerHooks(wm);
  assert.equal(wm.original_shouldAnimateActor, null);
  assert.equal(wm._shellwm.original_completed_minimize, null);
  assert.equal(wm._shellwm.original_completed_unminimize, null);
});

test('shellCompat: co-installed extension wrapper survives Magic Lamp disable/restore without clobbering or null passthrough (MED-02)', () => {
  let origCalls = 0;
  let otherExtCalls = 0;
  const origShouldAnimate = function (actor, types) {
    origCalls++;
    return `${this.marker}:${actor}:${types[0]}`;
  };
  const wm = {
    marker: 'wm',
    _shouldAnimateActor: origShouldAnimate,
    _shellwm: {
      completed_minimize: () => {},
      completed_unminimize: () => {},
    },
  };

  // 1. Magic Lamp patches first
  assert.equal(patchWindowManagerHooks(wm, false), true);
  const magicLampWrapper = wm._shouldAnimateActor;

  // 2. Another extension wraps on top of Magic Lamp
  const otherExtensionWrapper = (actor, types) => {
    otherExtCalls++;
    return magicLampWrapper(actor, types);
  };
  wm._shouldAnimateActor = otherExtensionWrapper;

  // 3. Magic Lamp disables: must NOT clobber otherExtensionWrapper and must turn magicLampWrapper into a passthrough
  restoreWindowManagerHooks(wm);
  assert.equal(wm._shouldAnimateActor, otherExtensionWrapper);
  assert.equal(wm.original_shouldAnimateActor, null);

  function _minimizeWindow() {
    return wm._shouldAnimateActor('win1', ['minimize']);
  }
  assert.equal(_minimizeWindow(), 'wm:win1:minimize');
  assert.equal(otherExtCalls, 1);
  assert.equal(origCalls, 1);

  // 4. Other extension disables and restores magicLampWrapper: still delegates via lexical closure!
  wm._shouldAnimateActor = magicLampWrapper;
  assert.equal(_minimizeWindow(), 'wm:win1:minimize');
  assert.equal(origCalls, 2);

  // 5. Magic Lamp re-enables on top of its retained wrapper and suppresses _minimizeWindow again
  assert.equal(patchWindowManagerHooks(wm, false), true);
  assert.equal(_minimizeWindow(), false);
  restoreWindowManagerHooks(wm);
  assert.equal(wm._shouldAnimateActor, origShouldAnimate);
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

  // Case 2: _redisplay is NOT called when _dashContainer already has children (HIGH-02)
  let redisplayCallsNonEmpty = 0;
  const overviewWithFallback = {
    dash: {
      _redisplay() {
        redisplayCallsNonEmpty++;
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
  assert.equal(redisplayCallsNonEmpty, 0);

  // Case 2b: _redisplay IS called when dash children are empty, and throws are survived cleanly (HIGH-02)
  let redisplayCallsEmpty = 0;
  const emptyDashOverview = {
    dash: {
      _redisplay() {
        redisplayCallsEmpty++;
        throw new Error('Private dash layout error');
      },
      _box: {
        get_children: () => [],
      },
    },
  };
  assert.equal(
    findDashIconForWindow(emptyDashOverview, windowTracker, metaWindow, false),
    null
  );
  assert.equal(redisplayCallsEmpty, 1);

  // Case 3: Unrecognized dash structure without _box/_dashContainer
  assert.equal(
    findDashIconForWindow({ dash: {} }, windowTracker, metaWindow, false),
    null
  );

  // Case 4: Negative multi-monitor coordinates (monitor positioned left/above primary)
  const leftMonitorOverview = {
    dash: {
      _box: {
        get_children: () => [
          {
            child: { app: { get_id: () => 'org.example.App.desktop' } },
            get_transformed_position: () => [-1200, 1020],
            get_width: () => 48,
            get_height: () => 48,
          },
        ],
      },
    },
  };
  assert.deepEqual(
    findDashIconForWindow(
      leftMonitorOverview,
      windowTracker,
      metaWindow,
      false
    ),
    { x: -1200, y: 1020, width: 48, height: 48 }
  );

  // Case 5 (LOW-01): Negative PID (-1) is not treated as a valid match
  const negPidOverview = {
    dash: {
      _box: {
        get_children: () => [
          {
            _delegate: { app: { get_id: () => null, get_pids: () => [-1] } },
            get_transformed_position: () => [200, 1020],
            get_width: () => 48,
            get_height: () => 48,
          },
        ],
      },
    },
  };
  assert.equal(
    findDashIconForWindow(negPidOverview, null, { get_pid: () => -1 }, false),
    null
  );

  // Case 6 (LOW-01): Mapped top-left (0, 0) icon is accepted when has_allocation() is true, rejected when false
  const originAllocatedOverview = {
    dash: {
      _box: {
        get_children: () => [
          {
            _delegate: { app: { get_id: () => 'org.example.App.desktop' } },
            has_allocation: () => true,
            get_transformed_position: () => [0, 0],
            get_width: () => 48,
            get_height: () => 48,
          },
        ],
      },
    },
  };
  assert.deepEqual(
    findDashIconForWindow(
      originAllocatedOverview,
      windowTracker,
      metaWindow,
      false
    ),
    { x: 0, y: 0, width: 48, height: 48 }
  );

  const originUnallocatedOverview = {
    dash: {
      _box: {
        get_children: () => [
          {
            _delegate: { app: { get_id: () => 'org.example.App.desktop' } },
            has_allocation: () => false,
            get_transformed_position: () => [0, 0],
            get_width: () => 48,
            get_height: () => 48,
          },
        ],
      },
    },
  };
  assert.equal(
    findDashIconForWindow(
      originUnallocatedOverview,
      windowTracker,
      metaWindow,
      false
    ),
    null
  );
});

test('shellCompat: resolveMonitorForWindow resolves indexed, primary, first, and null fallbacks', () => {
  const mon0 = { x: 0, y: 0, width: 1920, height: 1080 };
  const mon1 = { x: 1920, y: 0, width: 2560, height: 1440 };

  assert.equal(
    resolveMonitorForWindow(
      { monitors: [mon0, mon1], primaryMonitor: mon0 },
      { get_monitor: () => 1 }
    ),
    mon1
  );
  assert.equal(
    resolveMonitorForWindow(
      { monitors: [mon0, mon1], primaryMonitor: mon0 },
      { get_monitor: () => 99 }
    ),
    mon0
  );
  assert.equal(
    resolveMonitorForWindow(
      { monitors: [mon1], primaryMonitor: null },
      { get_monitor: () => 5 }
    ),
    mon1
  );
  assert.equal(resolveMonitorForWindow(null, { get_monitor: () => 0 }), null);
});

test('shellCompat: idempotent patching and completion helpers', () => {
  let minCalls = 0;
  let unminCalls = 0;
  const wm = {
    _shouldAnimateActor: () => true,
    _shellwm: {
      completed_minimize: () => {
        minCalls++;
      },
      completed_unminimize: () => {
        unminCalls++;
      },
    },
  };

  // Unpatched fallback calls completed_* directly
  completeWindowManagerMinimize(wm, 'a');
  completeWindowManagerUnminimize(wm, 'b');
  assert.equal(minCalls, 1);
  assert.equal(unminCalls, 1);

  // Calling patch twice must not stack wrappers
  patchWindowManagerHooks(wm, false);
  const firstWrapper = wm._shouldAnimateActor;
  patchWindowManagerHooks(wm, false);
  assert.equal(wm._shouldAnimateActor, firstWrapper);

  completeWindowManagerMinimize(wm, 'a');
  completeWindowManagerUnminimize(wm, 'b');
  completeWindowManagerTransition(wm, 'completed_minimize', 'c');
  assert.equal(minCalls, 3);
  assert.equal(unminCalls, 2);

  restoreWindowManagerHooks(wm);
});

test('GnomeMagicLampExtension: skips patching atomically on GNOME Shell private API drift without blackholing completions (HIGH-05)', () => {
  mockState.reset();
  const origShouldAnimate = MainMock.wm._shouldAnimateActor;
  const origMin = () => {};
  const origUnmin = () => {};

  // Simulate future shell where _shouldAnimateActor is missing
  MainMock.wm._shouldAnimateActor = undefined;
  MainMock.wm._shellwm.completed_minimize = origMin;
  MainMock.wm._shellwm.completed_unminimize = origUnmin;

  const ext = new GnomeMagicLampExtension(createMockGioSettings());
  assert.doesNotThrow(() => ext.enable());

  // Completion hooks must NOT be blackholed when _shouldAnimateActor is unavailable
  assert.equal(MainMock.wm._shellwm.completed_minimize, origMin);
  assert.equal(MainMock.wm._shellwm.completed_unminimize, origUnmin);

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
  assert.equal(actor.get_effect('minimize-magic-lamp-effect'), null);

  assert.doesNotThrow(() => ext.disable());
  MainMock.wm._shouldAnimateActor = origShouldAnimate;
});

test('shellCompat: isPrivilegedModalActive distinguishes privileged system/lock modals from benign UI grabs', () => {
  const ActionMode = globalThis.__GJS_MOCKS__.Shell.ActionMode;

  assert.equal(
    isPrivilegedModalActive(
      { modalCount: 0, actionMode: ActionMode.SYSTEM_MODAL },
      ActionMode
    ),
    false
  );

  // Benign grabs (dock popup/preview, Alt+Tab, workspace animation, Looking Glass) must not block
  for (const benignMode of [
    ActionMode.NONE,
    ActionMode.NORMAL,
    ActionMode.POPUP,
    ActionMode.LOOKING_GLASS,
  ]) {
    assert.equal(
      isPrivilegedModalActive(
        {
          modalCount: 1,
          actionMode: benignMode,
          modalActorFocusStack: [{ actionMode: ActionMode.NORMAL }],
        },
        ActionMode
      ),
      false
    );
  }

  // Privileged modals (Polkit/system modal, lock/unlock/login screens) must block
  for (const privMode of [
    ActionMode.SYSTEM_MODAL,
    ActionMode.LOCK_SCREEN,
    ActionMode.UNLOCK_SCREEN,
    ActionMode.LOGIN_SCREEN,
  ]) {
    assert.equal(
      isPrivilegedModalActive(
        { modalCount: 1, actionMode: privMode, modalActorFocusStack: [] },
        ActionMode
      ),
      true
    );
  }

  // Nested popup opened above a system modal still reports privileged modal active
  assert.equal(
    isPrivilegedModalActive(
      {
        modalCount: 2,
        actionMode: ActionMode.POPUP,
        modalActorFocusStack: [
          { actionMode: ActionMode.NORMAL },
          { actionMode: ActionMode.SYSTEM_MODAL },
        ],
      },
      ActionMode
    ),
    true
  );

  // Missing actionMode metadata fails closed when modalCount > 0
  assert.equal(isPrivilegedModalActive({ modalCount: 1 }, ActionMode), true);
  assert.equal(
    isPrivilegedModalActive({ modalCount: 1, actionMode: 0 }, null),
    true
  );
});

test('shellCompat: completed_minimize/unminimize wrappers survive co-installed extension wrapping and degrade to passthrough on restore', () => {
  const calls = [];
  const shellwm = {
    tag: 'shellwm',
    completed_minimize(actor) {
      calls.push(['origMin', this.tag, actor]);
    },
    completed_unminimize(actor) {
      calls.push(['origUnmin', this.tag, actor]);
    },
  };
  const wm = {
    _shouldAnimateActor: () => true,
    _shellwm: shellwm,
  };

  // 1. Magic Lamp patches first -> calls are suppressed while active
  assert.equal(patchWindowManagerHooks(wm, false), true);
  const mlMinWrapper = shellwm.completed_minimize;
  const mlUnminWrapper = shellwm.completed_unminimize;
  shellwm.completed_minimize('a1');
  shellwm.completed_unminimize('a2');
  assert.deepEqual(calls, []);

  // Direct completion invokes original with `this === shellwm`
  completeWindowManagerMinimize(wm, 'a1');
  completeWindowManagerUnminimize(wm, 'a2');
  assert.deepEqual(calls, [
    ['origMin', 'shellwm', 'a1'],
    ['origUnmin', 'shellwm', 'a2'],
  ]);
  calls.length = 0;

  // 2. Another extension wraps on top of Magic Lamp's completion wrappers
  const otherMin = (actor) => {
    calls.push(['otherMin', actor]);
    return mlMinWrapper(actor);
  };
  const otherUnmin = (actor) => {
    calls.push(['otherUnmin', actor]);
    return mlUnminWrapper(actor);
  };
  shellwm.completed_minimize = otherMin;
  shellwm.completed_unminimize = otherUnmin;

  // 3. Magic Lamp disables first: preserves other extension's wrappers & passes through to originals
  restoreWindowManagerHooks(wm);
  assert.equal(shellwm.completed_minimize, otherMin);
  assert.equal(shellwm.completed_unminimize, otherUnmin);
  assert.equal(shellwm.original_completed_minimize, null);
  assert.equal(shellwm.original_completed_unminimize, null);

  shellwm.completed_minimize('b1');
  shellwm.completed_unminimize('b2');
  assert.deepEqual(calls, [
    ['otherMin', 'b1'],
    ['origMin', 'shellwm', 'b1'],
    ['otherUnmin', 'b2'],
    ['origUnmin', 'shellwm', 'b2'],
  ]);
  calls.length = 0;

  // 4. Other extension disables (restoring Magic Lamp's inactive wrappers) -> still pass-through
  shellwm.completed_minimize = mlMinWrapper;
  shellwm.completed_unminimize = mlUnminWrapper;
  shellwm.completed_minimize('c1');
  assert.deepEqual(calls, [['origMin', 'shellwm', 'c1']]);
  calls.length = 0;

  // 5. Magic Lamp re-enables on top of retained wrappers -> reuses & re-activates cleanly
  assert.equal(patchWindowManagerHooks(wm, false), true);
  assert.equal(shellwm.completed_minimize, mlMinWrapper);
  shellwm.completed_minimize('d1');
  assert.deepEqual(calls, []);
  completeWindowManagerMinimize(wm, 'd1');
  assert.deepEqual(calls, [['origMin', 'shellwm', 'd1']]);

  restoreWindowManagerHooks(wm);
  assert.notEqual(shellwm.completed_minimize, mlMinWrapper);
});
