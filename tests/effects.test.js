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
  createSettingsData,
  DEFAULT_SETTINGS,
  SETTING_RANGES,
} from '../src/settings/data.js';
import {
  AbstractCommonMagicLampEffect,
  deformFarEdge,
  deformNearEdge,
} from '../src/abstract/common.js';
import { MagicLampMinimizeEffect } from '../src/effects/minimize.js';
import { MagicLampUnminimizeEffect } from '../src/effects/unminimize.js';

const St = globalThis.__GJS_MOCKS__.St;
const Clutter = globalThis.__GJS_MOCKS__.Clutter;

test('AbstractCommonMagicLampEffect: sanitizes and clamps adversarial GSettings values', () => {
  mockState.reset();
  const badSettings = createSettingsData(
    createMockGioSettings({
      effect: 'malicious-invalid-effect',
      duration: -500,
      'ease-out': 1,
      'x-tiles': -10,
      'y-tiles': 999999.7,
      'enable-logging': 0,
    })
  );

  const effect = new AbstractCommonMagicLampEffect({
    settingsData: badSettings,
  });

  assert.equal(effect.EFFECT, DEFAULT_SETTINGS.EFFECT);
  assert.equal(effect.DURATION, DEFAULT_SETTINGS.DURATION);
  assert.equal(effect.EASE_OUT, true);
  assert.equal(effect.X_TILES, DEFAULT_SETTINGS.X_TILES);
  assert.equal(effect.Y_TILES, SETTING_RANGES.Y_TILES.max);
  assert.equal(effect.ENABLE_LOGGING, false);

  // Oversized/undersized duration and tile counts are clamped to SETTING_RANGES (HIGH-02)
  const clampedSettings = createSettingsData(
    createMockGioSettings({
      duration: 99999,
      'x-tiles': 100,
      'y-tiles': 100,
    })
  );
  const clampedEffect = new AbstractCommonMagicLampEffect({
    settingsData: clampedSettings,
  });
  assert.equal(clampedEffect.DURATION, SETTING_RANGES.DURATION.max);
  assert.equal(clampedEffect.X_TILES, SETTING_RANGES.X_TILES.max);
  assert.equal(clampedEffect.Y_TILES, SETTING_RANGES.Y_TILES.max);

  const lowDurationSettings = createSettingsData(
    createMockGioSettings({ duration: 15 })
  );
  const lowDurationEffect = new AbstractCommonMagicLampEffect({
    settingsData: lowDurationSettings,
  });
  assert.equal(lowDurationEffect.DURATION, SETTING_RANGES.DURATION.min);

  // NaN duration and fractional tile counts
  const nanSettings = createSettingsData(
    createMockGioSettings({
      duration: NaN,
      'x-tiles': 15.6,
      'y-tiles': 2.1,
    })
  );
  const effect2 = new AbstractCommonMagicLampEffect({
    settingsData: nanSettings,
  });
  assert.equal(effect2.DURATION, DEFAULT_SETTINGS.DURATION);
  assert.equal(effect2.X_TILES, 16);
  assert.equal(effect2.Y_TILES, 3);

  // LOW-02: Booleans and symbols must not coerce to 1 / throw in sanitizeNumber
  const boolSettings = createSettingsData(
    createMockGioSettings({
      duration: true,
      'x-tiles': true,
      'y-tiles': Symbol('bad'),
    })
  );
  const effect3 = new AbstractCommonMagicLampEffect({
    settingsData: boolSettings,
  });
  assert.equal(effect3.DURATION, DEFAULT_SETTINGS.DURATION);
  assert.equal(effect3.X_TILES, DEFAULT_SETTINGS.X_TILES);
  assert.equal(effect3.Y_TILES, DEFAULT_SETTINGS.Y_TILES);
});

test('Effects: register explicit extension-namespaced GTypeNames (LOW-04)', () => {
  assert.equal(
    AbstractCommonMagicLampEffect.$gtypeName,
    'GnomeMagicLamp_AbstractEffect'
  );
  assert.equal(
    MagicLampMinimizeEffect.$gtypeName,
    'GnomeMagicLamp_MinimizeEffect'
  );
  assert.equal(
    MagicLampUnminimizeEffect.$gtypeName,
    'GnomeMagicLamp_UnminimizeEffect'
  );
});

test('AbstractCommonMagicLampEffect: survives non-iterable actor.get_size() return (LOW-02)', () => {
  mockState.reset();
  const actor = new MockActor({
    parent: new MockContainer('window_group'),
    metaWindow: { get_monitor: () => 0 },
  });
  actor.get_size = () => ({ notIterable: true });

  const effect = new MagicLampMinimizeEffect();
  assert.doesNotThrow(() => actor.add_effect_with_name('min', effect));
  assert.equal(effect.window.width, 0);
  assert.equal(effect.window.height, 0);
  effect.destroy();
});

test('deformNearEdge & deformFarEdge: pure axis-agnostic math preserves identity at k=0, j=0 and finite output', () => {
  const nearGeometry = {
    winPrimary: 200,
    winSizePrimary: 800,
    winSecondary: 150,
    winSizeSecondary: 600,
    iconSizePrimary: 0,
    iconSecondary: 500,
    iconSizeSecondary: 48,
    borderPrimary: 0,
  };
  const farGeometry = {
    ...nearGeometry,
    borderPrimary: 1920,
  };

  for (const mode of ['default', 'sine']) {
    for (const tp of [0, 0.5, 1]) {
      for (const ts of [0, 0.5, 1]) {
        const [np, ns] = deformNearEdge(tp, ts, nearGeometry, 0, 0, mode);
        assert.ok(Math.abs(np - tp * 800) < 1e-6);
        assert.ok(Math.abs(ns - ts * 600) < 1e-6);

        const [fp, fs] = deformFarEdge(tp, ts, farGeometry, 0, 0, mode);
        assert.ok(Math.abs(fp - tp * 800) < 1e-6);
        assert.ok(Math.abs(fs - ts * 600) < 1e-6);

        // Mid-animation produces finite coordinates
        const [mp, ms] = deformNearEdge(tp, ts, nearGeometry, 1, 0.5, mode);
        assert.ok(Number.isFinite(mp) && Number.isFinite(ms));

        const [mfp, mfs] = deformFarEdge(tp, ts, farGeometry, 1, 0.5, mode);
        assert.ok(Number.isFinite(mfp) && Number.isFinite(mfs));
      }
    }
  }
});

test('AbstractCommonMagicLampEffect: multi-monitor & HiDPI icon side detection and RTL fallback', () => {
  mockState.reset();
  // Two 1920x1080 monitors side-by-side with HiDPI scale = 2
  const mon0 = { x: 0, y: 0, width: 1920, height: 1080 };
  const mon1 = { x: 1920, y: 0, width: 1920, height: 1080 };
  mockState.monitors = [mon0, mon1];
  mockState.primaryMonitor = mon0;
  mockState.monitorScale = 2;

  // Window on Monitor 1, icon at bottom of Monitor 1
  const parent = new MockContainer('window_group');
  const actorOnMon1 = new MockActor({
    x: 2200,
    y: 200,
    width: 800,
    height: 600,
    parent,
    metaWindow: { get_monitor: () => 1 },
  });
  parent.add_child(actorOnMon1);

  const bottomEffect = new MagicLampMinimizeEffect({
    getIcon: () => ({ x: 2800, y: 1050, width: 48, height: 48 }),
  });
  actorOnMon1.add_effect_with_name('min', bottomEffect);
  assert.equal(bottomEffect.iconMonitor, mon1);
  assert.equal(bottomEffect.iconPosition, St.Side.BOTTOM);
  bottomEffect.destroy();

  // Window on Monitor 1, icon at TOP of Monitor 0 (cross-monitor!)
  const crossTopEffect = new MagicLampMinimizeEffect({
    getIcon: () => ({ x: 900, y: 10, width: 48, height: 48 }),
  });
  actorOnMon1.add_effect_with_name('min', crossTopEffect);
  assert.equal(crossTopEffect.iconMonitor, mon0);
  assert.equal(crossTopEffect.iconPosition, St.Side.TOP);
  crossTopEffect.destroy();

  // Window on Monitor 0, icon at LEFT of Monitor 0
  const leftEffect = new MagicLampMinimizeEffect({
    getIcon: () => ({ x: 10, y: 500, width: 48, height: 48 }),
  });
  actorOnMon1.add_effect_with_name('min', leftEffect);
  assert.equal(leftEffect.iconMonitor, mon0);
  assert.equal(leftEffect.iconPosition, St.Side.LEFT);
  leftEffect.destroy();

  // Window on Monitor 0, icon at RIGHT of Monitor 0
  const rightEffect = new MagicLampMinimizeEffect({
    getIcon: () => ({ x: 1890, y: 500, width: 48, height: 48 }),
  });
  actorOnMon1.add_effect_with_name('min', rightEffect);
  assert.equal(rightEffect.iconMonitor, mon0);
  assert.equal(rightEffect.iconPosition, St.Side.RIGHT);
  rightEffect.destroy();

  // RTL layout override when icon is on the right half and classified as TOP
  mockState.layoutDirection = Clutter.TextDirection.RTL;
  const rtlEffect = new MagicLampMinimizeEffect({
    getIcon: () => ({ x: 1400, y: 200, width: 48, height: 48 }),
  });
  actorOnMon1.add_effect_with_name('min', rtlEffect);
  assert.equal(rtlEffect.iconMonitor, mon0);
  assert.equal(rtlEffect.iconPosition, St.Side.RIGHT);
  assert.equal(rtlEffect.icon.x, 0);
  assert.equal(rtlEffect.icon.y, 200);
  assert.equal(rtlEffect.icon.width, 0);
  assert.equal(rtlEffect.icon.height, 48);
  rtlEffect.destroy();

  // Icon on left edge of mon1 (x=1920) must resolve to mon1 LEFT, not mon0 RIGHT
  mockState.layoutDirection = Clutter.TextDirection.LTR;
  const mon1EdgeEffect = new MagicLampMinimizeEffect({
    getIcon: () => ({ x: 1920, y: 500, width: 48, height: 48 }),
  });
  actorOnMon1.add_effect_with_name('min', mon1EdgeEffect);
  assert.equal(mon1EdgeEffect.iconMonitor, mon1);
  assert.equal(mon1EdgeEffect.iconPosition, St.Side.LEFT);
  mon1EdgeEffect.destroy();
});

test('AbstractCommonMagicLampEffect: isolates actor in overlay below Main.layoutManager.modalDialogGroup and resists restacking (CRIT-01, MED-01)', () => {
  mockState.reset();
  const windowGroup = globalThis.global.window_group;
  MainMock.uiGroup.insert_child_below(
    windowGroup,
    MainMock.layoutManager.modalDialogGroup
  );
  const actor = new MockActor({
    x: 100,
    y: 100,
    width: 800,
    height: 600,
    parent: windowGroup,
    metaWindow: { get_monitor: () => 0 },
  });
  windowGroup.add_child(actor);

  const effect = new MagicLampMinimizeEffect({
    settingsData: createSettingsData(createMockGioSettings()),
    getIcon: () => ({ x: 960, y: 1060, width: 48, height: 48 }),
  });

  // MED-01: Must not retain getIcon closure reference on effect instance
  assert.equal(effect.getIcon, undefined);

  actor.add_effect_with_name('minimize', effect);
  const overlay = actor.get_parent();
  assert.notEqual(overlay, MainMock.uiGroup);
  assert.equal(overlay.name, 'gnome-magic-lamp-overlay');
  assert.equal(overlay.reactive, false);
  assert.equal(overlay.clip_to_allocation, false);
  assert.equal(overlay.x, 0);
  assert.equal(overlay.y, 0);
  assert.equal(overlay.get_parent(), MainMock.uiGroup);
  assert.ok(
    MainMock.uiGroup.children.indexOf(overlay) >
      MainMock.uiGroup.children.indexOf(windowGroup),
    'Overlay container must stay above global.window_group'
  );
  assert.ok(
    MainMock.uiGroup.children.indexOf(overlay) <
      MainMock.uiGroup.children.indexOf(
        MainMock.layoutManager.modalDialogGroup
      ),
    'Overlay container must be stacked below Main.layoutManager.modalDialogGroup'
  );

  // Simulate Mutter/extension restacking actor to the bottom of its parent:
  // must stay trapped inside the overlay above global.window_group (not uiGroup index 0)
  actor.get_parent().set_child_below_sibling(actor, null);
  assert.equal(actor.get_parent(), overlay);
  assert.ok(
    MainMock.uiGroup.children.indexOf(overlay) >
      MainMock.uiGroup.children.indexOf(windowGroup),
    'Lowering actor inside its parent must not drop it below global.window_group'
  );

  // Trigger timeline completion
  effect.timerId.emit('completed');
  assert.equal(actor.get_parent(), windowGroup);
  assert.equal(actor.get_effect('minimize'), null);
  assert.equal(overlay.get_parent(), null);
  assert.equal(overlay.destroyed, true);
  assert.equal(effect._overlayContainer, null);
  // MED-01: External references released on destroy
  assert.equal(effect.settingsData, null);
  assert.equal(effect.monitor, null);
  assert.equal(effect.iconMonitor, null);
  assert.equal(effect._deformSide, null);
});

test('AbstractCommonMagicLampEffect: handles actor destroy signal and rescues orphaned actor on reparent failure (HIGH-04)', () => {
  mockState.reset();
  let metaUnminimizeCalls = 0;

  // Case 1: Actor destroyed mid-unminimize skips reparenting and skips meta_window.unminimize
  const parent1 = new MockContainer('window_group');
  const actor1 = new MockActor({
    parent: parent1,
    metaWindow: {
      get_monitor: () => 0,
      minimized: true,
      unminimize: () => {
        metaUnminimizeCalls++;
      },
    },
  });
  parent1.add_child(actor1);

  const unminEffect = new MagicLampUnminimizeEffect();
  actor1.add_effect_with_name('unminimize', unminEffect);
  const overlay1 = actor1.get_parent();
  actor1.emit('destroy');
  assert.equal(unminEffect._isDestroying, true);
  assert.equal(metaUnminimizeCalls, 0);
  assert.equal(parent1.children.includes(actor1), false);
  assert.equal(overlay1.get_parent(), null);
  assert.equal(overlay1.destroyed, true);

  // Case 2: _originalParent.add_child throws on restore -> falls back to global.window_group
  const throwingParent = new MockContainer('disposed_group');
  const actor2 = new MockActor({
    parent: throwingParent,
    metaWindow: { get_monitor: () => 0 },
  });
  throwingParent.add_child(actor2);

  const minEffect = new MagicLampMinimizeEffect();
  actor2.add_effect_with_name('minimize', minEffect);
  const overlay2 = actor2.get_parent();
  throwingParent.add_child = () => {
    throw new Error('Original parent disposed');
  };

  assert.doesNotThrow(() => minEffect.destroy());
  assert.equal(actor2.get_parent(), globalThis.global.window_group);
  assert.equal(overlay2.get_parent(), null);
  assert.equal(overlay2.destroyed, true);

  // Case 3: overlay.remove_child throws -> must NOT destroy live actor via overlay.destroy()
  const stableParent = new MockContainer('window_group');
  const actor3 = new MockActor({
    parent: stableParent,
    metaWindow: { get_monitor: () => 0 },
  });
  stableParent.add_child(actor3);

  const minEffect3 = new MagicLampMinimizeEffect();
  actor3.add_effect_with_name('minimize', minEffect3);
  const overlay3 = actor3.get_parent();
  overlay3.remove_child = () => {
    throw new Error('Simulated remove failure');
  };

  assert.doesNotThrow(() => minEffect3.destroy());
  assert.equal(overlay3.destroyed, false);
  assert.equal(actor3.get_parent(), overlay3);
});

test('AbstractCommonMagicLampEffect: external detachment via vfunc_set_actor(null) does not re-enter remove_effect', () => {
  mockState.reset();
  const windowGroup = new MockContainer('window_group');
  const actor = new MockActor({
    x: 100,
    y: 100,
    width: 800,
    height: 600,
    parent: windowGroup,
    metaWindow: { get_monitor: () => 0 },
  });
  windowGroup.add_child(actor);

  let removeEffectCalls = 0;
  const origRemoveEffect = actor.remove_effect.bind(actor);
  actor.remove_effect = (eff) => {
    removeEffectCalls++;
    origRemoveEffect(eff);
  };

  const effect = new MagicLampMinimizeEffect({
    getIcon: () => ({ x: 960, y: 1060, width: 48, height: 48 }),
  });
  actor.add_effect_with_name('minimize', effect);

  // Detach externally via actor.remove_effect (which calls vfunc_set_actor(null))
  actor.remove_effect(effect);
  assert.equal(removeEffectCalls, 1);
  assert.equal(actor.get_parent(), windowGroup);
});

test('AbstractCommonMagicLampEffect: aborts cleanly on monitors-changed or when Main.overview becomes visible', () => {
  mockState.reset();
  const windowGroup = new MockContainer('window_group');
  const actor = new MockActor({
    parent: windowGroup,
    metaWindow: { get_monitor: () => 0 },
  });
  windowGroup.add_child(actor);

  const effect1 = new MagicLampMinimizeEffect();
  actor.add_effect_with_name('minimize', effect1);
  MainMock.layoutManager.emit('monitors-changed');
  assert.equal(effect1._isDestroying, true);
  assert.equal(actor.get_effect('minimize'), null);

  // Overview visible during frame tick
  const effect2 = new MagicLampMinimizeEffect();
  actor.add_effect_with_name('minimize', effect2);
  mockState.overviewVisible = true;
  effect2.timerId.emit('new-frame', 16);
  assert.equal(effect2._isDestroying, true);
  assert.equal(actor.get_effect('minimize'), null);

  // Benign popup grab during frame tick must NOT abort animation
  const ActionMode = globalThis.__GJS_MOCKS__.Shell.ActionMode;
  mockState.overviewVisible = false;
  const effect3 = new MagicLampMinimizeEffect();
  actor.add_effect_with_name('minimize', effect3);
  mockState.modalCount = 1;
  mockState.actionMode = ActionMode.POPUP;
  effect3.timerId.emit('new-frame', 16);
  assert.equal(effect3._isDestroying, false);
  assert.equal(actor.get_effect('minimize'), effect3);

  // Active privileged system modal dialog during frame tick aborts cleanly
  mockState.actionMode = ActionMode.SYSTEM_MODAL;
  effect3.timerId.emit('new-frame', 32);
  assert.equal(effect3._isDestroying, true);
  assert.equal(actor.get_effect('minimize'), null);
});

test('MagicLampMinimizeEffect & MagicLampUnminimizeEffect: progress split and completion callbacks', () => {
  mockState.reset();
  let completedMinimizeCount = 0;
  let completedUnminimizeCount = 0;
  let metaUnminimizeCount = 0;

  MainMock.wm._shellwm.original_completed_minimize = () => {
    completedMinimizeCount++;
  };
  MainMock.wm._shellwm.original_completed_unminimize = () => {
    completedUnminimizeCount++;
  };

  const windowGroup = new MockContainer('window_group');
  const actor = new MockActor({
    parent: windowGroup,
    metaWindow: {
      get_monitor: () => 0,
      minimized: true,
      unminimize: () => {
        metaUnminimizeCount++;
      },
    },
  });
  windowGroup.add_child(actor);

  const minEffect = new MagicLampMinimizeEffect();
  actor.add_effect_with_name('minimize', minEffect);
  assert.equal(minEffect.vfunc_modify_paint_volume({}), false);

  minEffect.timerId.setProgress(0.15);
  minEffect.timerId.emit('new-frame', 16);
  assert.ok(minEffect.k > 0 && minEffect.k < 1);
  assert.equal(minEffect.j, 0);

  minEffect.timerId.setProgress(0.65);
  minEffect.timerId.emit('new-frame', 32);
  assert.equal(minEffect.k, 1);
  assert.ok(minEffect.j > 0 && minEffect.j < 1);

  minEffect.destroy();
  assert.equal(completedMinimizeCount, 1);

  const unminEffect = new MagicLampUnminimizeEffect();
  actor.add_effect_with_name('unminimize', unminEffect);
  assert.equal(unminEffect.vfunc_modify_paint_volume({}), false);

  unminEffect.timerId.setProgress(0.35);
  unminEffect.timerId.emit('new-frame', 16);
  assert.equal(unminEffect.k, 1);
  assert.ok(unminEffect.j > 0 && unminEffect.j < 1);

  unminEffect.timerId.setProgress(0.85);
  unminEffect.timerId.emit('new-frame', 32);
  assert.ok(unminEffect.k > 0 && unminEffect.k < 1);
  assert.equal(unminEffect.j, 0);

  unminEffect.destroy();
  assert.equal(metaUnminimizeCount, 1);
  assert.equal(completedUnminimizeCount, 1);
});

test('Fuzz & property-based test: vfunc_deform_vertex never produces NaN or Infinity across all sides, effects, and offscreen bounds', () => {
  mockState.reset();
  const iconsBySide = [
    { x: 960, y: 1070, width: 48, height: 48 }, // BOTTOM
    { x: 5, y: 500, width: 48, height: 48 }, // LEFT
    { x: 1900, y: 500, width: 48, height: 48 }, // RIGHT
    { x: 960, y: 10, width: 48, height: 48 }, // TOP
  ];

  // Include normal, partially off-screen, and zero-crossing window geometries
  const windowConfigs = [
    { x: 100, y: 100, width: 800, height: 600 },
    { x: -400, y: -300, width: 400, height: 300 }, // Triggers rawWidth === 0 / rawHeight === 0 at k=1!
    { x: 1920, y: 1080, width: 400, height: 300 }, // Triggers rawFullWidth === 0 / rawFullHeight === 0 at k=1!
    { x: 0, y: 0, width: 1920, height: 1080 },
    { x: -800, y: -600, width: 400, height: 300 }, // Crosses 0 at k=0.5!
  ];

  for (const effectMode of ['default', 'sine']) {
    const settingsData = createSettingsData(
      createMockGioSettings({ effect: effectMode, 'ease-out': true })
    );

    for (const icon of iconsBySide) {
      for (const winCfg of windowConfigs) {
        const actor = new MockActor({
          ...winCfg,
          parent: new MockContainer(),
          metaWindow: { get_monitor: () => 0 },
        });

        const effect = new MagicLampMinimizeEffect({
          settingsData,
          getIcon: () => ({ ...icon }),
        });
        actor.add_effect_with_name('min', effect);

        for (const progress of [0, 0.15, 0.3, 0.5, 0.75, 1]) {
          effect.update_progress(progress);

          for (const tx of [0, 0.25, 0.5, 0.75, 1]) {
            for (const ty of [0, 0.25, 0.5, 0.75, 1]) {
              const vertex = { tx, ty, x: 0, y: 0 };
              effect.vfunc_deform_vertex(winCfg.width, winCfg.height, vertex);

              assert.ok(
                Number.isFinite(vertex.x),
                `Non-finite vertex.x=${vertex.x} for mode=${effectMode}, side=${effect.iconPosition}, progress=${progress}`
              );
              assert.ok(
                Number.isFinite(vertex.y),
                `Non-finite vertex.y=${vertex.y} for mode=${effectMode}, side=${effect.iconPosition}, progress=${progress}`
              );
            }
          }
        }

        effect.destroy();
      }
    }
  }
});

test('Effects: non-finite icon/progress/vertex inputs never produce NaN or throw', () => {
  mockState.reset();
  const actor = new MockActor({
    parent: new MockContainer(),
    metaWindow: { get_monitor: () => 0 },
  });

  const minEffect = new MagicLampMinimizeEffect({
    getIcon: () => ({
      x: Infinity,
      y: -Infinity,
      width: NaN,
      height: -50,
    }),
  });
  actor.add_effect_with_name('min', minEffect);

  for (const badProgress of [NaN, Infinity, -Infinity, -1, 2]) {
    minEffect.update_progress(badProgress);
    assert.ok(minEffect.k >= 0 && minEffect.k <= 1);
    assert.ok(minEffect.j >= 0 && minEffect.j <= 1);
    const v = { tx: 0.5, ty: 0.5, x: 0, y: 0 };
    minEffect.vfunc_deform_vertex(800, 600, v);
    assert.ok(Number.isFinite(v.x));
    assert.ok(Number.isFinite(v.y));
  }

  // Non-finite w/h, v.tx/v.ty, or null vertex must be ignored safely (MED-03)
  assert.doesNotThrow(() => {
    minEffect.vfunc_deform_vertex(NaN, 600, { tx: 0.5, ty: 0.5, x: 0, y: 0 });
    minEffect.vfunc_deform_vertex(800, Infinity, {
      tx: 0.5,
      ty: 0.5,
      x: 0,
      y: 0,
    });
    const badTxVertex = { tx: NaN, ty: 0.5, x: 12, y: 34 };
    minEffect.vfunc_deform_vertex(800, 600, badTxVertex);
    assert.equal(badTxVertex.x, 12);
    assert.equal(badTxVertex.y, 34);
    const badTyVertex = { tx: 0.5, ty: Infinity, x: 56, y: 78 };
    minEffect.vfunc_deform_vertex(800, 600, badTyVertex);
    assert.equal(badTyVertex.x, 56);
    assert.equal(badTyVertex.y, 78);
    minEffect.vfunc_deform_vertex(800, 600, null);
  });
  minEffect.destroy();

  const unminEffect = new MagicLampUnminimizeEffect();
  actor.add_effect_with_name('unmin', unminEffect);
  for (const badProgress of [NaN, Infinity, -Infinity, -0.5, 1.5]) {
    unminEffect.update_progress(badProgress);
    assert.ok(unminEffect.k >= 0 && unminEffect.k <= 1);
    assert.ok(unminEffect.j >= 0 && unminEffect.j <= 1);
  }
  unminEffect.destroy();
});

test('Effects: frame-0 minimize and frame-1 unminimize preserve exact vertex identity across all sides (MED-03)', () => {
  mockState.reset();
  const iconsBySide = [
    { name: 'BOTTOM', x: 960, y: 1070, width: 48, height: 48 },
    { name: 'LEFT', x: 5, y: 500, width: 48, height: 48 },
    { name: 'RIGHT', x: 1900, y: 500, width: 48, height: 48 },
    { name: 'TOP', x: 960, y: 10, width: 48, height: 48 },
  ];

  const winW = 800;
  const winH = 600;

  for (const effectMode of ['default', 'sine']) {
    const settingsData = createSettingsData(
      createMockGioSettings({ effect: effectMode, 'ease-out': true })
    );

    for (const icon of iconsBySide) {
      for (const [label, EffectClass, identityProgress] of [
        ['minimize@0', MagicLampMinimizeEffect, 0],
        ['unminimize@1', MagicLampUnminimizeEffect, 1],
      ]) {
        const actor = new MockActor({
          x: 200,
          y: 150,
          width: winW,
          height: winH,
          parent: new MockContainer('window_group'),
          metaWindow: { get_monitor: () => 0 },
        });
        const effect = new EffectClass({
          settingsData,
          getIcon: () => ({
            x: icon.x,
            y: icon.y,
            width: icon.width,
            height: icon.height,
          }),
        });
        actor.add_effect_with_name('test-identity', effect);
        effect.update_progress(identityProgress);

        for (const tx of [0, 0.25, 0.5, 0.75, 1]) {
          for (const ty of [0, 0.25, 0.5, 0.75, 1]) {
            const v = { tx, ty, x: 0, y: 0 };
            effect.vfunc_deform_vertex(winW, winH, v);
            assert.ok(
              Math.abs(v.x - tx * winW) < 1e-6,
              `${label} ${icon.name} (${effectMode}) x jump: got ${v.x}, expected ${tx * winW}`
            );
            assert.ok(
              Math.abs(v.y - ty * winH) < 1e-6,
              `${label} ${icon.name} (${effectMode}) y jump: got ${v.y}, expected ${ty * winH}`
            );
          }
        }

        effect.destroy();
      }
    }
  }
});
