# AGENTS.md — Coding & Quality Guidelines

This document defines the engineering standards, DRY conventions, GNOME Shell / EGO rules, and verification workflows for **GNOME Magic Lamp** (`gnome-magic-lamp@kyleabaker.github.com`).

For system design, lifecycle diagrams, mathematical formulas, and module maps, see [ARCHITECTURE.md](ARCHITECTURE.md). For installation and release usage, see [README.md](README.md).

---

## Quick Reference

- **Target Runtime:** GNOME Shell `49`, `50`, `51` (Wayland), GJS ES modules (`"type": "module"`).
- **Node.js Version:** `>= 22.15.0` (required by `node:module` `registerHooks` in `tests/helpers/gjs-env.js`).
- **License:** `GPL-3.0-or-later` (keep file headers, `package.json`, and `README.md` consistent).
- **Default Verification Suite:**
  ```bash
  npx prettier --check '**/*.{js,ts,xml,html,json,css,scss,yaml,yml,md}'
  npm run lint
  npm test
  npm run test:fuzz
  make -f tools/Makefile
  ```

---

## Process Isolation & Module Boundaries

Maintain strict import boundaries between GNOME Shell's compositor process and the GTK4 preferences process:

- **Shell runtime** (`extension.js`, `src/abstract/*`, `src/effects/*`): import only `gi://Clutter`, `gi://GObject`, `gi://Shell`, `gi://St`, `resource:///org/gnome/shell/...`, and local modules. **Never** import `gi://Gtk` or `gi://Adw`.
- **Shell compatibility layer** (`src/utils/shellCompat.js`): keep free of `gi://` and `resource://` imports by accepting `Main`, `Shell.ActionMode`, and `Shell.WindowTracker` as injected parameters so it stays directly importable under `gjs -m` and unit tests.
- **Preferences runtime** (`prefs.js`): import only `gi://Adw`, `gi://Gio`, `gi://Gtk`, `resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js`, and shared pure-JS modules (`src/settings/data.js`). **Never** import `gi://Clutter`, `gi://Meta`, `gi://Shell`, or `gi://St`.
- **Shared pure-JS modules** (`src/settings/data.js`, `src/utils/common.js`, `src/utils/logger.js`): keep free of all `gi://` and `resource://` imports so they load cleanly in Shell, Prefs, Node unit tests, and standalone `gjs -m` checks.

---

## DRY Methodology & Single Source of Truth

Before adding new code or helpers, reuse and extend the existing abstractions instead of duplicating logic:

1. **Axis-Agnostic Deformation Math (`src/abstract/common.js`):**
   - Keep near-edge (`LEFT`, `TOP`) geometry formulas solely in `deformNearEdge` and far-edge (`RIGHT`, `BOTTOM`) formulas solely in `deformFarEdge`.
   - Keep `_deformLeft`, `_deformTop`, `_deformRight`, and `_deformBottom` as thin axis-mapping adapters. Never copy-paste vertex equations across dock sides.
2. **Single Source of Truth for Settings & Bounds (`src/settings/data.js` + GSettings XML):**
   - Define allowed values (`EFFECT_OPTIONS`), defaults (`DEFAULT_SETTINGS`), and numeric bounds (`SETTING_RANGES`) in `src/settings/data.js`, and keep them synchronized with `<choices>` and `<range>` in `schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml`.
   - Reuse `SETTING_RANGES` and `DEFAULT_SETTINGS` everywhere (effects, preferences, tests, fuzz harness). Do not introduce diverging numeric literals.
   - Define tuning parameters as named module-level constants (e.g., `DEFAULT_SPLIT`, `ICON_EDGE_EPSILON`, `DURATION_SCALE_MIN`, `DURATION_SCALE_MAX`, `MAX_CONCURRENT_EFFECTS`).
3. **Centralized GNOME Shell Compatibility (`src/utils/shellCompat.js`):**
   - Keep all private GNOME Shell API interactions (`Main.wm._shouldAnimateActor`, `Main.wm._shellwm.completed_*`, `Main.overview.dash.*`), monitor resolution (`resolveMonitorForWindow`), and privileged modal detection (`isPrivilegedModalActive`) isolated in `src/utils/shellCompat.js`.
   - Parameterize symmetric minimize/unminimize hook operations through `COMPLETION_METHODS` and `completeWindowManagerTransition` instead of duplicating per-method branches.
4. **Shared Progress Normalization (`src/abstract/common.js`):**
   - Normalize raw timeline progress `p` into `[0, 1]` and validate `split` in `(0, 1)` once inside `AbstractCommonMagicLampEffect._normalizeProgress` / `update_progress`.
   - Concrete effect subclasses (`MagicLampMinimizeEffect`, `MagicLampUnminimizeEffect`) should override only `_init`, `_applyProgress(p, split)`, and `destroy_actor(actor)`.
5. **Reusable Preferences Builders & Dynamic Reset (`prefs.js`):**
   - Reuse `_appendActionRow`, `addSlider`, `addComboRow`, and `addSwitchRow` rather than repeating `Adw.ActionRow` setup boilerplate.
   - Reset preferences dynamically by iterating `settings.settings_schema.list_keys()` with `settings.reset(key)` (keeping the `DEFAULT_SETTINGS` fallback for mock `settings` objects).
6. **Parameterized Logger Factory (`src/utils/logger.js`):**
   - Create standard console-level methods via `createLogMethod(level)` so gating, prefixing (`[GnomeMagicLamp]`), and text sanitization stay uniform.
7. **Reusable CI Workflow (`.github/workflows/verify-and-build.yaml`):**
   - Place shared formatting, linting, unit test, fuzz test, build, and smoke-check steps in `.github/workflows/verify-and-build.yaml` and call it via `workflow_call` from `ci.yaml` and `release.yaml`. Do not duplicate build pipelines across workflow files.
8. **Consistent UUID Validation:**
   - Validate `metadata.json` `.uuid` against `^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$` in shell scripts, Makefile checks, and GitHub Actions workflows before interpolating it into paths or command arguments.

---

## Code Quality, GNOME Shell & EGO Standards

### Modern GJS & ESM Conventions

- **No `'use strict';` directives:** ES modules (`"type": "module"`) are always strict.
- **Explicit `GTypeName`:** Register every GObject subclass with an extension-namespaced name: `GObject.registerClass({ GTypeName: 'GnomeMagicLamp_...' }, this)`.
- **Frame-clock timing:** Drive animations with `Clutter.Timeline` bound to the actor; avoid `GLib.timeout_add` / `GLib.idle_add` timers unless strictly required and explicitly cleaned up on `disable()`.
- **Formatting & linting:** Comply with `.prettierrc` (`semi: true`, `singleQuote: true`, `trailingComma: "es5"`, `printWidth: 80`, `tabWidth: 2`, `@prettier/plugin-xml`) and `eslint.config.js` (`ecmaVersion: 2022`, `prettier/prettier: error`). Because CI checks Prettier across `**/*.{js,ts,xml,html,json,css,scss,yaml,yml,md}`, always format edited Markdown, YAML, XML, and JSON files as well as JavaScript.

### Lifecycle, Teardown & Reference Safety

- **Resilient `disable()`:** Disconnect `global.window_manager` signals first, isolate per-actor and per-effect cleanup inside `try/catch`, pass `{ skipMetaUnminimize: true }`, and guarantee `_restoreWindowManager()`, `_activeEffects` clearing, and `settingsData = null` inside a `finally` block.
- **Disconnect every signal:** Track and disconnect all handlers connected to `global.window_manager` (`minimize`, `unminimize`, `kill-window-effects`), `Clutter.Timeline` (`new-frame`, `completed`), `Main.layoutManager` (`monitors-changed`), `Clutter.Actor` (`destroy`), and `Gio.Settings` (`changed` on `window::close-request`).
- **1-for-1 Mutter completion invariant:** Every `Shell.WM` `minimize` or `unminimize` emission must result in **exactly one** call to the corresponding original completion hook (`original_completed_minimize` / `original_completed_unminimize`). Guard effect completion with `_completed` and only run fallback completion in `catch` blocks when `!effect?._completed`.
- **Atomic, coexistence-safe WM hooks:** Verify all required `Main.wm` / `_shellwm` hooks exist before mutating any of them, and roll back if signal connection throws. Capture wrapped originals in lexical closures alongside an `_active` flag so restored wrappers degrade to transparent pass-throughs if another extension wraps the same method.
- **Avoid GObject-to-JS reference cycles:** Do not retain actor- or extension-capturing closures (such as `getIcon`) on effect instances after `_init()`. Null external object references (`_onDestroy`, `_originalParent`, `settingsData`, `monitor`, `iconMonitor`, `_deformSide`) inside `destroy()`.
- **Preferences widget hygiene (`prefs.js`):**
  - Keep all GTK/Libadwaita widget references locally scoped inside `fillPreferencesWindow()` — never assign widgets to `this`.
  - Use modern Libadwaita rows (`Adw.ComboRow` with `Gtk.StringList`, `Adw.SwitchRow`, `Adw.ActionRow`); avoid deprecated GTK4 APIs (e.g., `Gtk.ComboBoxText`).
  - Prefer `Gio.Settings.bind` for bidirectional sync with external `gsettings` / `dconf` edits.
  - Place action controls (like Reset) in standard `Adw.PreferencesGroup` rows; do not traverse private `Adw.PreferencesWindow` widget trees (`window.get_content()`).
  - Use responsive widget sizing (avoid oversized fixed pixel widths that break narrow windows).

### Compositor Boundaries, Input Validation & Main-Thread Health

- **Respect transition gates:** Suppress (and abort mid-flight where applicable) animations when Overview is visible, `isPrivilegedModalActive(Main, Shell.ActionMode)` is `true`, `St.Settings.get().enable_animations` is `false`, `St.Settings.get().reduced_motion === St.ReducedMotion.REDUCE`, the window is not on the active workspace, `_activeEffects.size >= MAX_CONCURRENT_EFFECTS`, `actor.get_texture()` is missing, or `actor.get_size()` is non-finite / non-positive.
- **Preserve modal Z-order & parent recovery:** Reparent animated actors into an isolated `gnome-magic-lamp-overlay` container beneath `Main.layoutManager.modalDialogGroup` (falling back to `Main.modalDialogGroup` in simplified mocks) in `Main.uiGroup`. Skip reparenting and `meta_window.unminimize()` when `_actorDestroyed` or `actor.is_destroyed()` is `true`. If restoring `_originalParent` throws after removing from the overlay/`Main.uiGroup`, fall back to `global.window_group` so actors are never orphaned.
- **Protect the compositor main thread:**
  - Never add synchronous filesystem, network, or D-Bus calls in runtime code.
  - Do not call `Main.overview.dash._redisplay()` unconditionally on every transition; only call it when `dashBox.get_children().length === 0`.
  - Keep `vfunc_deform_vertex` branch-minimal by pre-caching `_deformSide` during initialization.
- **Defensive numeric & metadata handling:**
  - Reject `null`, `undefined`, booleans, symbols, and blank strings before numeric coercion (preventing coercions like `Number(true) === 1`).
  - Guard `vfunc_deform_vertex` with `Number.isFinite` checks on `v.tx`, `v.ty`, `w`, `h`, and positive window dimensions; protect denominators with `safeDenom`.
  - Preserve the identity invariant: at `k === 0 && j === 0`, vertex output must equal `(v.tx * w, v.ty * h)`.
  - Treat only positive integers (`Number.isInteger(pid) && pid > 0`) as valid process IDs (Mutter returns `-1` when unknown).
  - Verify iterable/array returns before destructuring API outputs (e.g., `actor.get_size()`, `dashElement.get_transformed_position()`).

### Logging & Privacy

- Route all diagnostics through `logger` in `src/utils/logger.js` gated by `enable-logging`.
- Guard expensive or string-building diagnostic expressions behind `if (loggingEnabled)` so disabled logging stays cheap.
- **Never log raw window titles** (`meta_window.get_title()`); use non-sensitive identifiers such as `meta_window.get_wm_class()`.
- Keep ASCII/C1 control-character stripping and length capping (`256` chars) intact in `sanitizeLogText()`.

### Documentation & Comments

- Write accurate JSDoc contracts on exported helpers and core class methods, including precise parameter types (e.g., `Adw.PreferencesWindow`, `{ get: Function, set: Function }`), preconditions, and invariants.
- Keep comments, log text, and metadata descriptions accurate to the implementation (`minimize` and `unminimize`, not `maximize`; Wayland log-out/log-in reload, not legacy Xorg `Alt+F2 -> r`).
- Update `ARCHITECTURE.md` whenever changing module boundaries, lifecycle invariants, schema keys, private Shell API usage, or build/CI architecture.

---

## Packaging, Tooling & Supply-Chain Hygiene

- **No compiled schemas in Git or EGO `.zip`:** Keep `schemas/gschemas.compiled` untracked (`.gitignore`) and excluded from `dist/` and the packaged `.zip`. GNOME Shell compiles `.gschema.xml` on install (`gnome-extensions install`).
- **Keep `DIST_FILES` lean:** Only ship runtime files listed in `tools/Makefile` (`schemas src extension.js LICENSE metadata.json prefs.js`). When adding or removing a runtime module, update `required` in `tools/smoke-test`. Keep the `.zip` under `100 KB`.
- **Safe dependency installation:** Use `npm ci --ignore-scripts` in builds and CI, and `npm install --ignore-scripts` for intentional manual upgrades (`tools/update`). Keep dependency upgrades decoupled from build/install commands.
- **Shell scripts:** Always start with `set -euo pipefail`, double-quote variable expansions, validate extracted metadata values, and use `mktemp -d` with `trap 'rm -rf "$TMP_DIR"' EXIT` for temporary files.
- **GitHub Actions:** Pin actions to full 40-character commit SHAs (with a trailing version comment), declare minimal `permissions` blocks (`contents: read` at workflow top level; elevate only on the specific job that needs it), and prefer the built-in `gh` CLI over adding third-party release actions.

---

## Testing Expectations

- **Unit tests (`npm test`):** Add or update tests under `tests/` (`effects.test.js`, `extension-prefs.test.js`, `shell-compat.test.js`, `utils.test.js`) when changing behavior. Reset `mockState` cleanly between tests.
  - Deformation changes: assert finite coordinates across all 4 dock sides (`LEFT`, `TOP`, `RIGHT`, `BOTTOM`), both wave modes (`'default'`, `'sine'`), and exact frame-0/frame-1 identity at `k === 0 && j === 0`.
  - Lifecycle/transition changes: assert exact 1-for-1 `completed_minimize` / `completed_unminimize` invocation counts, safe `disable()` restoration under throwing actor/effect cleanup, and mid-flight abort handling (`kill-window-effects`, `actor::destroy`, `monitors-changed`, privileged modals).
  - Settings/schema changes: update `src/settings/data.js`, `schemas/*.gschema.xml`, `prefs.js` (if applicable), and unit/fuzz assertions together.
- **Property/fuzz tests (`npm run test:fuzz`):** Run under `gjs -m` whenever modifying easing math, settings serialization/schema, Dash icon probing, or WM hook patching. Pass `FUZZ_SEED=<number>` to reproduce a specific seed.
- **Smoke & bundle check (`./tools/smoke-test --check-bundle`):** Run via `make -f tools/Makefile` after changes affecting `metadata.json`, schemas, module layout, or packaging.
- **Nested GNOME Shell check (when changing Shell API integration or targeting a new Shell version):**
  ```bash
  dbus-run-session -- gnome-shell --devkit
  ```
