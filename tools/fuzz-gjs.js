#!/usr/bin/env -S gjs -m
/*
 * GNOME Magic Lamp for GNOME Shell
 *
 * Defensive CI/QA property & fuzz harness for pure logic, GSettings schema
 * constraints, dash icon probing, and WM hook patching under real GJS.
 */

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { easeOutCubic } from '../src/utils/common.js';
import {
  createSettingsData,
  EFFECT_OPTIONS,
  SETTING_RANGES,
} from '../src/settings/data.js';
import {
  findDashIconForWindow,
  patchWindowManagerHooks,
  restoreWindowManagerHooks,
} from '../src/utils/shellCompat.js';

// Deterministic Mulberry32 PRNG for reproducible CI failures
function makeRng(seed = 0x5eedcafe) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assert(cond, msg) {
  if (!cond) throw new Error(`[FUZZ-FAIL] ${msg}`);
}

const seedEnv = GLib.getenv('FUZZ_SEED');
const rng = makeRng(seedEnv ? Number(seedEnv) : 0x5eedcafe);
const HOSTILE_SCALARS = [
  undefined,
  null,
  false,
  true,
  0,
  -0,
  1,
  -1,
  1e-9,
  -1e-9,
  1e-4,
  -1e-4,
  Number.NaN,
  Infinity,
  -Infinity,
  Number.MAX_VALUE,
  -Number.MAX_VALUE,
  Number.MIN_VALUE,
  '',
  '   ',
  'sine',
  'default',
  'a\0b',
  'line1\n\x1b[31mline2',
  {},
  [],
  {
    valueOf() {
      return Number.NaN;
    },
  },
];

// 1. Fuzz easeOutCubic invariants: finity, range [0, 1], and monotonicity
for (const v of HOSTILE_SCALARS) {
  for (const enabled of [false, true, null, 1, 'yes']) {
    const out = easeOutCubic(v, enabled);
    assert(
      Number.isFinite(out) && out >= 0 && out <= 1,
      `easeOutCubic bounds violated: ${out}`
    );
  }
}
for (let i = 0; i < 5000; i++) {
  const a = rng();
  const b = Math.min(1, a + rng() * 0.05);
  assert(
    easeOutCubic(b, true) + 1e-12 >= easeOutCubic(a, true),
    `Non-monotonic at [${a}, ${b}]`
  );
}

// 2. Fuzz real compiled GSettings + memory backend against hostile types
const schemaDir = GLib.dir_make_tmp('gml-fuzz-schema-XXXXXX');
try {
  const proc = Gio.Subprocess.new(
    [
      'glib-compile-schemas',
      '--strict',
      `--targetdir=${schemaDir}`,
      'schemas/',
    ],
    Gio.SubprocessFlags.NONE
  );
  proc.wait_check(null);

  const source = Gio.SettingsSchemaSource.new_from_directory(
    schemaDir,
    null,
    false
  );
  const schema = source.lookup(
    'org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp',
    false
  );
  assert(Boolean(schema), 'Compiled GSettings schema could not be loaded');

  const backend = Gio.memory_settings_backend_new();
  const settings = Gio.Settings.new_full(schema, backend, null);
  const data = createSettingsData(settings);

  for (const sample of HOSTILE_SCALARS) {
    for (const [name, accessor] of Object.entries(data)) {
      accessor.set(sample);
      const readBack = accessor.get();
      assert(
        readBack !== undefined && readBack !== null,
        `${name}.get() returned nullish`
      );
      if (name === 'EFFECT') {
        assert(
          EFFECT_OPTIONS.includes(readBack),
          `EFFECT.get() returned invalid choice: ${readBack}`
        );
      } else if (
        name === 'DURATION' ||
        name === 'X_TILES' ||
        name === 'Y_TILES'
      ) {
        const range = SETTING_RANGES[name];
        assert(
          Number.isFinite(readBack) &&
            readBack >= range.min &&
            readBack <= range.max,
          `${name}.get() out of range: ${readBack}`
        );
      } else if (name === 'EASE_OUT' || name === 'ENABLE_LOGGING') {
        assert(
          typeof readBack === 'boolean',
          `${name}.get() returned non-boolean: ${typeof readBack}`
        );
      }
    }
  }
} finally {
  const dir = Gio.File.new_for_path(schemaDir);
  const iter = dir.enumerate_children(
    'standard::name',
    Gio.FileQueryInfoFlags.NONE,
    null
  );
  let info;
  while ((info = iter.next_file(null)) !== null) {
    dir.get_child(info.get_name()).delete(null);
  }
  dir.delete(null);
}

// 3. Fuzz findDashIconForWindow against negative PIDs, malformed positions, and throwing delegates
for (let i = 0; i < 1000; i++) {
  const pid = HOSTILE_SCALARS[Math.floor(rng() * HOSTILE_SCALARS.length)];
  const x = (rng() - 0.5) * 10000;
  const y = (rng() - 0.5) * 10000;
  const w = (rng() - 0.2) * 200;
  const h = (rng() - 0.2) * 200;
  const startEmpty = rng() < 0.2;
  let redisplayed = false;

  const children = [
    null,
    {},
    {
      _delegate: { app: { get_id: () => null, get_pids: () => [-1, 0, 42] } },
      get_transformed_position: () =>
        rng() < 0.2 ? [Number.NaN, Infinity] : [x, y],
      get_width: () => w,
      get_height: () => h,
    },
  ];

  const overview = {
    dash: {
      _redisplay: () => {
        redisplayed = true;
        if (rng() < 0.1) throw new Error('redisplay fault');
      },
      _box: {
        get_children: () => (startEmpty && !redisplayed ? [] : children),
      },
    },
  };
  const res = findDashIconForWindow(
    overview,
    null,
    { get_pid: () => pid },
    false
  );
  if (res !== null) {
    assert(
      Number.isFinite(res.x) &&
        Number.isFinite(res.y) &&
        res.width > 0 &&
        res.height > 0,
      `Invalid icon rect returned: ${JSON.stringify(res)}`
    );
  }
}

// 4. Fuzz WM hook patch/restore idempotence across rapid enable/disable cycles
const origShouldAnimate = () => true;
const wm = {
  _shouldAnimateActor: origShouldAnimate,
  _shellwm: { completed_minimize: () => {}, completed_unminimize: () => {} },
};
for (let i = 0; i < 200; i++) {
  if (rng() < 0.5) patchWindowManagerHooks(wm, false);
  else restoreWindowManagerHooks(wm);
}
restoreWindowManagerHooks(wm);
assert(
  wm.original_shouldAnimateActor === null ||
    wm.original_shouldAnimateActor === undefined,
  'WM hook leaked'
);
assert(
  wm._shouldAnimateActor === origShouldAnimate,
  'WM _shouldAnimateActor was not restored'
);

console.log('[FUZZ] All property invariants passed.');
