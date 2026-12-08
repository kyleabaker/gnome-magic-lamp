# Architecture — GNOME Magic Lamp

## Overview

**GNOME Magic Lamp** (`gnome-magic-lamp@kyleabaker.github.com`) is a GNOME Shell extension targeting **GNOME Shell 49, 50, and 51** (Wayland) that replaces the stock window minimize and unminimize animations with a Compiz-inspired mesh deformation effect powered by `Clutter.DeformEffect`.

- **Module System:** Standard GNOME 45+ ECMAScript modules (`"type": "module"`).
- **Session Mode:** `metadata.json` omits `"session-modes"`, so GNOME Shell defaults to `["user"]`. The extension is inactive on `unlock-dialog`; GNOME Shell automatically invokes `disable()` when locking the screen and `enable()` upon unlock.
- **License:** `GPL-3.0-or-later`.
- **Runtime Footprint:** Pure compositor animation (`extension.js` + `src/**`) paired with an isolated GTK4/Libadwaita preferences dialog (`prefs.js`). The runtime makes zero network requests, spawns zero subprocesses, exposes zero D-Bus services, and performs zero filesystem, clipboard, or notification I/O.

---

## Process Architecture & System Boundaries

The extension spans two separate OS processes that communicate exclusively through `Gio.Settings` (`dconf`).

```mermaid
flowchart LR
    Client["Wayland / X11 Client Windows"]
    Shell["gnome-shell Compositor (extension.js, src/**)"]
    Prefs["org.gnome.Shell.Extensions (prefs.js — GTK4 / Libadwaita)"]
    Dconf["dconf / Gio.Settings"]
    Journal["systemd-journald (conditional console logger)"]

    Client -->|"Shell.WM signals and Meta.Window geometry"| Shell
    Prefs <-->|"Gio.Settings.bind and changed signals"| Dconf
    Dconf -->|"Sanitized settings reads"| Shell
    Shell -->|"Sanitized single-line logs (enable-logging)"| Journal
```

### Runtime Boundaries

1. **Client Windows → `gnome-shell` Compositor:** Client applications interact indirectly when triggering `minimize`, `unminimize`, or `kill-window-effects` transitions on `Shell.WM`, publishing taskbar icon hints (`meta_window.get_icon_geometry()`), or exposing metadata (`get_monitor()`, `get_pid()`, `get_wm_class()`, workspace assignment).
2. **`dconf` / `GSettings` & `prefs.js` → `gnome-shell` Compositor:** `prefs.js` executes in the separate `org.gnome.Shell.Extensions` GTK4 process and shares configuration solely via the `org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp` schema. Both the compiled GSettings schema (`<choices>` / `<range>`) and runtime sanitizers (`createSettingsData`, `AbstractCommonMagicLampEffect._init`) enforce value bounds.
3. **Console Logger → `systemd-journald`:** When `enable-logging` is `true`, `src/utils/logger.js` emits prefixed (`[GnomeMagicLamp]`), control-character-stripped, length-capped (256-character) single-line log entries via `console.*`, readable via `journalctl /usr/bin/gnome-shell -f` (`./tools/logs`).
4. **Build / CI Tooling → Extension Bundle:** Make, shell scripts, and GitHub Actions workflows compile/validate schemas, run unit/fuzz/smoke checks, and assemble `dist/gnome-magic-lamp@kyleabaker.github.com.zip` for installation under `~/.local/share/gnome-shell/extensions/`.

### Process Import Isolation

| Layer                        | Files                                                                                            | Allowed Imports                                                                                                                                          |
| :--------------------------- | :----------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Shell Compositor Runtime** | `extension.js`, `src/abstract/common.js`, `src/effects/minimize.js`, `src/effects/unminimize.js` | `gi://Clutter`, `gi://GObject`, `gi://Shell`, `gi://St`, `resource:///org/gnome/shell/...`, local modules                                                |
| **Shell Compat Layer (DI)**  | `src/utils/shellCompat.js`                                                                       | Zero `gi://` or `resource://` imports; receives `Main`, `Shell.ActionMode`, and `Shell.WindowTracker` via parameters, enabling direct `gjs -m` execution |
| **Preferences Runtime**      | `prefs.js`                                                                                       | `gi://Adw`, `gi://Gio`, `gi://Gtk`, `resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js`, `src/settings/data.js`                              |
| **Shared Pure-JS Modules**   | `src/settings/data.js`, `src/utils/common.js`, `src/utils/logger.js`                             | Zero `gi://` or `resource://` imports; directly importable in both runtimes, Node tests, and `gjs -m`                                                    |

---

## Interface Inventory

| Surface Category                                     | Runtime (`extension.js`, `prefs.js`, `src/**`)                                                                                                                                                                                                                                                         | Tooling / Repo (`tools/**`, `.github/**`, `README.md`)                                                                       | Primary Locations                                                    |
| :--------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- |
| **Window Manager Signals**                           | `global.window_manager` (`Shell.WM`): `'minimize'`, `'unminimize'`, `'kill-window-effects'`                                                                                                                                                                                                            | None                                                                                                                         | `extension.js`                                                       |
| **Actor, Layout & Timeline Signals**                 | `Clutter.Actor::destroy`, `Main.layoutManager::monitors-changed`, `Clutter.Timeline::new-frame`, `Clutter.Timeline::completed`                                                                                                                                                                         | None                                                                                                                         | `src/abstract/common.js`                                             |
| **Window Metadata & Geometry**                       | `meta_window.get_icon_geometry()`, `get_monitor()`, `get_pid()`, `get_wm_class()`, `minimized`, `is_on_all_workspaces()`, `located_on_workspace()`; `actor.get_x()`, `get_y()`, `get_size()`                                                                                                           | None                                                                                                                         | `extension.js`, `src/abstract/common.js`, `src/utils/shellCompat.js` |
| **Shell Layout, Modal & Dash State**                 | `Main.layoutManager` (`monitors`, `primaryMonitor`), `Main.overview.visible`, `Main.modalCount`, `Main.actionMode`, `Main.modalActorFocusStack`, `St.Settings.get().enable_animations`, `Main.overview.dash` (`_box`, `_dashContainer`, `_redisplay`), `global.display.get_current_layout_direction()` | None                                                                                                                         | `extension.js`, `src/abstract/common.js`, `src/utils/shellCompat.js` |
| **`GSettings` / `prefs.js` IPC**                     | Keys: `effect` (`s`), `duration` (`d`), `ease-out` (`b`), `x-tiles` (`d`), `y-tiles` (`d`), `enable-logging` (`b`); `Gio.Settings.bind`, `changed::effect` / `changed`                                                                                                                                 | Schema compiled strictly and queried in `tools/smoke-test` and `tools/fuzz-gjs.js`                                           | `src/settings/data.js`, `prefs.js`, `schemas/*.gschema.xml`          |
| **Custom D-Bus Services / Proxies**                  | None                                                                                                                                                                                                                                                                                                   | None                                                                                                                         | N/A                                                                  |
| **Network (`Soup` / HTTP / WS)**                     | None                                                                                                                                                                                                                                                                                                   | `curl` quick-install in `README.md`; `npm` / GitHub Actions                                                                  | `README.md`, `tools/update`, `.github/workflows/`                    |
| **Subprocesses (`Gio.Subprocess` / `GLib.spawn_*`)** | None                                                                                                                                                                                                                                                                                                   | `jq`, `zip`, `glib-compile-schemas`, `gnome-extensions`, `gjs`, `python3`, `gh`; `Gio.Subprocess` inside `tools/fuzz-gjs.js` | `tools/Makefile`, `tools/smoke-test`, `tools/fuzz-gjs.js`            |
| **Filesystem / Clipboard / Notifications**           | None                                                                                                                                                                                                                                                                                                   | Writes `dist/`, `schemas/gschemas.compiled` (excluded from git and `.zip`), `~/.local/share/gnome-shell/extensions/$UUID`    | `tools/Makefile`, `tools/setup-dev-symlink`                          |

---

## Module Structure & Dependencies

```mermaid
flowchart TD
    EXT["extension.js — GnomeMagicLampExtension"]
    PREFS["prefs.js — Prefs"]
    MIN["src/effects/minimize.js — MagicLampMinimizeEffect"]
    UNMIN["src/effects/unminimize.js — MagicLampUnminimizeEffect"]
    ABS["src/abstract/common.js — AbstractCommonMagicLampEffect"]
    COMPAT["src/utils/shellCompat.js — WM, modal, monitor, Dash helpers"]
    DATA["src/settings/data.js — Schema constants and accessors"]
    UTIL["src/utils/common.js — easeOutCubic"]
    LOG["src/utils/logger.js — logger"]

    EXT --> MIN
    EXT --> UNMIN
    EXT --> COMPAT
    EXT --> DATA
    EXT --> LOG

    PREFS --> DATA

    MIN --> ABS
    MIN --> UTIL
    MIN --> COMPAT

    UNMIN --> ABS
    UNMIN --> UTIL
    UNMIN --> COMPAT

    ABS --> DATA
    ABS --> COMPAT
    ABS --> LOG

    COMPAT --> LOG
```

### Registered GObject Types

| File                        | Class                           | Explicit `GTypeName`              | Base Class                      |
| :-------------------------- | :------------------------------ | :-------------------------------- | :------------------------------ |
| `src/abstract/common.js`    | `AbstractCommonMagicLampEffect` | `GnomeMagicLamp_AbstractEffect`   | `Clutter.DeformEffect`          |
| `src/effects/minimize.js`   | `MagicLampMinimizeEffect`       | `GnomeMagicLamp_MinimizeEffect`   | `AbstractCommonMagicLampEffect` |
| `src/effects/unminimize.js` | `MagicLampUnminimizeEffect`     | `GnomeMagicLamp_UnminimizeEffect` | `AbstractCommonMagicLampEffect` |

---

## Extension Lifecycle & Window Transition Flow

### `enable()` and `disable()`

- **`enable()`:**
  1. Creates `this.settingsData = createSettingsData(this.getSettings())` and `this._activeEffects = new Set()`.
  2. Verifies `typeof global.window_manager?.connect === 'function'`.
  3. Calls `patchWindowManagerHooks(Main.wm, this.ENABLE_LOGGING)` atomically.
  4. Connects `'minimize'`, `'unminimize'`, and `'kill-window-effects'` inside a `try/catch`; if signal connection throws, disconnects any partially attached handlers and calls `restoreWindowManagerHooks(Main.wm)`.
- **`disable()`:**
  1. Disconnects all `global.window_manager` signals (`_minimizeId`, `_unminimizeId`, `_killEffectsId`).
  2. Iterates `global.get_window_actors()` and any remaining entries in `this._activeEffects` with per-item `try/catch` guards, passing `{ skipMetaUnminimize: true }` so teardown never unexpectedly restores minimized windows.
  3. Inside a `finally` block, clears and nulls `this._activeEffects`, calls `_restoreWindowManager()`, and nulls `this.settingsData`.

### Window Transition Sequence

```mermaid
sequenceDiagram
    participant WM as Shell.WM (Mutter)
    participant Ext as GnomeMagicLampExtension
    participant Effect as MagicLamp*Effect
    participant UI as Main.uiGroup
    participant TL as Clutter.Timeline

    WM->>Ext: minimize / unminimize (actor)
    Ext->>Ext: _removeEffects(actor)
    alt Suppressed (overview, privileged modal, animations off, reduced motion, inactive workspace, unrenderable actor, active >= 6)
        Ext->>WM: completeFallback (original completed_*)
    else Animate
        Ext->>Effect: new EffectClass({ settingsData, getIcon, onDestroy })
        Note over Effect: Resolves icon once in _init (closure not retained)
        Ext->>Ext: _activeEffects.add(effect)
        Ext->>Effect: actor.add_effect_with_name(name, effect)
        Effect->>Effect: Capture monitor & window geometry, determine side, set_n_tiles
        Effect->>UI: Reparent actor into isolated overlay below Main.layoutManager.modalDialogGroup
        Effect->>TL: Start timeline (scaled duration)
        loop Each frame (new-frame)
            TL->>Effect: on_tick_elapsed
            alt Overview visible, privileged modal active, or inactive workspace
                Effect->>Effect: destroy()
            else Active
                Effect->>Effect: update_progress -> _applyProgress(p, split)
                Effect->>Effect: invalidate() -> vfunc_deform_vertex(w, h, v)
            end
        end
        TL->>Effect: completed (or switch-workspace / monitors-changed / actor or overlay destroy / kill-window-effects)
        Effect->>Ext: onDestroy(effect) -> delete from _activeEffects
        Effect->>UI: Restore original parent & destroy overlay (fallback: global.window_group)
        Effect->>WM: destroy_actor -> original completed_* (once via _completed)
    end
```

### Core Lifecycle Invariants

- **1-for-1 Mutter Completion:** Every `Shell.WM` `'minimize'` or `'unminimize'` emission invokes the corresponding completion callback (`original_completed_minimize` / `original_completed_unminimize`) exactly once to keep Mutter's internal transition counter balanced. Each effect guards completion with `this._completed = true`, and `_handleWindowTransition`'s `catch` path invokes `completeFallback` only when `!effect?._completed`.
- **Concurrency Cap:** `MAX_CONCURRENT_EFFECTS = 6` in `extension.js`. Transitions beyond the cap delegate directly to `completeFallback`.
- **Compositor Z-Order:** During animation, `vfunc_set_actor` reparents `actor` from its original parent (typically `global.window_group`) into a dedicated, non-reactive per-effect `Clutter.Actor` (`gnome-magic-lamp-overlay`) inserted into `Main.uiGroup` via `insert_child_below(overlay, Main.layoutManager.modalDialogGroup)` when present (falling back to `Main.modalDialogGroup` for test mocks). Keeping `actor` as the sole child of its overlay prevents Mutter or extension stacking updates against `actor.get_parent()` (e.g., `set_child_below_sibling(actor, null)`) from lowering the window underneath `global.window_group` and the desktop wallpaper, while keeping animated windows beneath system modal dialogs.
- **Actor Disposal & Reparenting Recovery:** `AbstractCommonMagicLampEffect` connects to `actor::destroy` (`_actorDestroyed = true`, `_skipMetaUnminimize = true`) and also checks `actor.is_destroyed()` on early detach, skipping reparenting and `meta_window.unminimize()` when an actor is already destroyed while still detaching and destroying the per-effect overlay container. It also connects to `overlay::destroy` so externally disposed overlays abort cleanly without touching disposed GObjects. If an actor arrives already inside a stale `gnome-magic-lamp-overlay` from an earlier failure, `_reparentToOverlay()` recovers `_originalParent` to `global.window_group` and destroys the orphaned overlay. On mid-reparent throw, `_originalParent` is cleared after rescuing `actor`. If restoring `_originalParent` fails after removing `actor` from its overlay container, `actor` is re-attached to `global.window_group` if parentless; `_destroyOverlayContainer()` avoids calling `overlay.destroy()` while any live child actor remains attached.
- **Workspace Switch Isolation:** `switch-workspace` aborts active non-sticky effects (`!is_on_all_workspaces()`) with `_skipMetaUnminimize = true` when `from !== to`, and `on_tick_elapsed` aborts via `isActorOnActiveWorkspace()` if a window moves off the active workspace mid-flight.
- **Accessibility & Renderability Gates:** Beyond `enable_animations`, `_evaluateSuppressionFlags()` suppresses transitions when `St.Settings.get().reduced_motion === St.ReducedMotion.REDUCE`, `actor.get_texture()` is nullish, or `actor.get_size()` lacks finite positive dimensions.
- **Reference Ownership:** `params.getIcon` executes synchronously once inside `_init()` and is never stored on `this`. On teardown, `destroy()` nulls `_onDestroy`, `_originalParent`, `_overlayContainer`, `_overlayDestroyId`, `_borderPrimary`, `settingsData`, `monitor`, `iconMonitor`, and `_deformSide`.

---

## Private GNOME Shell API Isolation (`src/utils/shellCompat.js`)

All interactions with undocumented GNOME Shell internals are encapsulated in `src/utils/shellCompat.js`:

| Private Symbol                                              | Role                                                                                                           | Behavior & Safeguards                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| :---------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Main.wm._shouldAnimateActor`                               | Suppresses stock minimize/unminimize animations while passing through map, destroy, and size-change animations | Checked alongside completion hooks before any patching. Wrapped with a lexical closure over `origShouldAnimate`, marked with `_isMagicLampWrapper`, and gated by `_active`. Call-site matching uses `isMinimizeCallerStack()` anchored to frame starts for `_minimizeWindow` / `_unminimizeWindow` (supporting both SpiderMonkey `fn@` and V8 `at [Obj.]fn` stack formats in strictly linear time). On restore, `_active` is cleared first so retained wrappers become transparent pass-throughs if another extension also wrapped the method. |
| `Main.wm._shellwm.completed_minimize`                       | Replaced with a gated no-op while enabled so stock WM handlers do not complete transitions prematurely         | Managed uniformly via `COMPLETION_METHODS` (`patchCompletionMethod` / `restoreCompletionMethod`). Uses the same `_active` flag and lexical pass-through to `origMethod.call(shellwm, actor)` as `_shouldAnimateActor`, preserving outer wrappers from co-installed extensions on restore and reusing retained wrappers on re-enable. Original reference stored on `original_completed_minimize` and invoked once per transition via `completeWindowManagerTransition()`.                                                                       |
| `Main.wm._shellwm.completed_unminimize`                     | Same as above for unminimize                                                                                   | Managed uniformly via `COMPLETION_METHODS` with the same `_active` lexical pass-through safeguards. Original reference stored on `original_completed_unminimize`.                                                                                                                                                                                                                                                                                                                                                                              |
| `Main.overview.dash._box` / `_dashContainer` & `_redisplay` | Secondary fallback for locating an application's dock icon rectangle                                           | `_redisplay()` is called only when `dashBox.get_children().length === 0`. Matches children by `Shell.WindowTracker` app ID or strictly positive integer PID (`Number.isInteger(rawPid) && rawPid > 0`). Accepts `(0, 0)` coordinates only when `has_allocation()` returns truthy.                                                                                                                                                                                                                                                              |

### Atomic Patching

`patchWindowManagerHooks(wm, isLoggingEnabled)` returns `boolean`. It verifies that `wm._shouldAnimateActor`, `wm._shellwm.completed_minimize`, and `wm._shellwm.completed_unminimize` are all functions before mutating any property. If any symbol is missing, it logs a warning (when logging is enabled), leaves `Main.wm` untouched, and returns `false`.

### Privileged Modal Classification

`isPrivilegedModalActive(main, actionModes)` returns `false` when `Main.modalCount <= 0`. When a modal grab is active, it checks `Main.actionMode` and every entry in `Main.modalActorFocusStack` against the bitmask:

```text
SYSTEM_MODAL | LOCK_SCREEN | UNLOCK_SCREEN | LOGIN_SCREEN
```

This allows animations during benign Shell grabs (dock popups, menus, Alt+Tab) while suppressing or aborting them during system modals (such as Polkit authentication prompts) and lock/login states. If `actionModes` provides no non-zero mask or `main.actionMode` is unavailable, any positive `modalCount` is treated as privileged.

---

## Icon Resolution & Dock Side Classification

### Target Icon Resolution Priority (`extension.js` → `_getIcon`)

1. **Native Window Manager Geometry:** `actor.meta_window.get_icon_geometry()` when `hasIcon` is `true` and `width > 0 && height > 0` (used by Dash-to-Dock, Dash-to-Panel, and GNOME Classic Window List for per-monitor taskbar icons).
2. **Overview Dash Lookup:** `findDashIconForWindow(Main.overview, Shell.WindowTracker.get_default(), metaWindow, enableLogging)`.
3. **Monitor Bottom-Center Fallback:** `{ x: monitor.x + monitor.width / 2, y: monitor.y + monitor.height, width: 0, height: 0 }` using `resolveMonitorForWindow()` (`monitors[monitorIndex] || primaryMonitor || monitors[0]`).
4. **Zero-Origin Fallback:** `{ x: 0, y: 0, width: 0, height: 0 }` if no monitor geometry is available.

### Multi-Monitor Normalization & Edge Selection (`src/abstract/common.js`)

1. `_initializeIconPosition()` resolves `this.iconMonitor` by checking which monitor contains the icon's center point, then checking which monitor contains the icon's origin `(x, y)` (inclusive), then selecting the nearest usable monitor by squared Euclidean distance (handling auto-hidden docks positioned just off-screen), and finally falling back to `this.monitor` (the window's monitor).
2. Both `this.window` and `this.icon` coordinates are converted into `this.monitor`'s local coordinate frame (`coord - this.monitor.{x,y}`).
3. `_determineIconSide()` classifies the dock edge of `this.iconMonitor` using `ICON_EDGE_EPSILON = 40` pixels in order:
   - `iconRelY + icon.height >= height - 40` → `St.Side.BOTTOM`
   - `iconRelX <= 40` → `St.Side.LEFT`
   - `iconRelX + icon.width >= width - 40` → `St.Side.RIGHT`
   - Otherwise → `St.Side.TOP` (overridden to `St.Side.RIGHT` under `Clutter.TextDirection.RTL` when `iconRelX > width / 2`)
4. `_resolveBorderPrimary()` computes the snapped border offset `this._borderPrimary` in `this.monitor`'s frame; when `toTheBorder` is `true` (default), the icon position snaps to that edge and zeroes its perpendicular extent (`width = 0` for `LEFT`/`RIGHT`; `height = 0` for `TOP`/`BOTTOM`).
5. `_resolveDeformSide()` selects and caches the window-relative side adapter (`_deformLeft`, `_deformTop`, `_deformRight`, or `_deformBottom`) against `this._borderPrimary` so docks sitting on a shared inner seam between monitors (or opposite an off-screen window) deform smoothly across the seam instead of collapsing at `k = 1`, while keeping `this.iconPosition` accurate to `this.iconMonitor`.

---

## Deformation Pipeline & Mathematical Model

### Timeline & Duration Scaling

Animations run on a frame-clock-driven `Clutter.Timeline` bound to `actor` (no `GLib.timeout_add` / `idle_add` timers). Effective duration scales with window-to-monitor area ratio so small dialogs do not feel sluggish and large windows do not snap abruptly:

- `areaRatio = monitorArea > 0 ? windowArea / monitorArea : 1`
- `scaleFactor = clamp(areaRatio, 0.75, 1.5)` (`DURATION_SCALE_MIN = 0.75`, `DURATION_SCALE_MAX = 1.5`)
- `duration = max(1, round(DURATION * scaleFactor))` (yielding `75–1500 ms` across the `100–1000 ms` setting range)

### Two-Phase Progress Model (`DEFAULT_SPLIT = 0.3`)

`AbstractCommonMagicLampEffect._normalizeProgress(progress)` clamps raw timeline progress `p` to `[0, 1]` and validates `split` in `(0, 1)` before invoking subclass `_applyProgress(p, split)`. When `EASE_OUT` is enabled, each phase passes through `easeOutCubic(t, isEnabled)` (`1 - (1 - t)^3` on clamped `[0, 1]`).

| Effect Subclass                 | Initial `(k, j)` | Phase 1                                                   | Phase 2                                                    | Completion Hook                                                                                                                                   |
| :------------------------------ | :--------------- | :-------------------------------------------------------- | :--------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`MagicLampMinimizeEffect`**   | `(0, 0)`         | `p ∈ [0, split]`: `k` (taper) ramps `0 → 1`; `j = 0`      | `p ∈ (split, 1]`: `k = 1`; `j` (collapse) ramps `0 → 1`    | `completeWindowManagerMinimize(Main.wm, actor)`                                                                                                   |
| **`MagicLampUnminimizeEffect`** | `(1, 1)`         | `p ∈ [0, 1 - split]`: `k = 1`; `j` (expand) ramps `1 → 0` | `p ∈ (1 - split, 1]`: `k` (untaper) ramps `1 → 0`; `j = 0` | Calls `actor.meta_window.unminimize()` if `!_skipMetaUnminimize && meta_window.minimized`, then `completeWindowManagerUnminimize(Main.wm, actor)` |

### Axis-Agnostic Vertex Deformation

Per-vertex math is factored into two pure exported functions in `src/abstract/common.js`, each operating on a primary axis (perpendicular to the dock edge) and a secondary axis (parallel to the dock edge):

| Dock Side        | Adapter Method  | Shared Helper    | Primary Axis           | Secondary Axis         | Border Reference                                 |
| :--------------- | :-------------- | :--------------- | :--------------------- | :--------------------- | :----------------------------------------------- |
| `St.Side.LEFT`   | `_deformLeft`   | `deformNearEdge` | `x` (`v.tx`, `width`)  | `y` (`v.ty`, `height`) | `iconMonitor.x - monitor.x`                      |
| `St.Side.TOP`    | `_deformTop`    | `deformNearEdge` | `y` (`v.ty`, `height`) | `x` (`v.tx`, `width`)  | `iconMonitor.y - monitor.y`                      |
| `St.Side.RIGHT`  | `_deformRight`  | `deformFarEdge`  | `x` (`v.tx`, `width`)  | `y` (`v.ty`, `height`) | `iconMonitor.x + iconMonitor.width - monitor.x`  |
| `St.Side.BOTTOM` | `_deformBottom` | `deformFarEdge`  | `y` (`v.ty`, `height`) | `x` (`v.tx`, `width`)  | `iconMonitor.y + iconMonitor.height - monitor.y` |

- **Wave Styles (`EFFECT_OPTIONS`):**
  - `'default'`: Full-period (`2π`) sine wave modulated by the vertex's secondary-axis distance between window and icon divided by `7`, scaled by `k`.
  - `'sine'`: Two-period (`4π`) sine wave modulated by `winSizeSecondary / 14`, scaled by `k`.
- **Numerical Invariants:**
  - `vfunc_deform_vertex(w, h, v)` exits early if uninitialized, destroying, or if any of `v.tx`, `v.ty`, `w`, `h`, `window.width`, or `window.height` is non-finite (or window dimensions are `<= 0`).
  - `safeDenom(value)` substitutes `1` when `Math.abs(value) < 1e-4`.
  - At `k === 0 && j === 0` (with `toTheBorder` snapping `iconSizePrimary` to `0`), both `deformNearEdge` and `deformFarEdge` produce the identity mapping `(v.x, v.y) = (v.tx * w, v.ty * h)`.
  - Output coordinates are scaled by `(w / window.width, h / window.height)` to map window-local coordinates to the actor's current allocation.
- **Mesh Size & Paint Volume:**
  - Each frame invokes `vfunc_deform_vertex` for `(X_TILES + 1) * (Y_TILES + 1)` vertices (`441` at the default `20 × 20`; `2,601` at the maximum `50 × 50`).
  - `vfunc_modify_paint_volume` returns `false` so Clutter does not clip deformed vertices outside the actor's un-deformed bounding box.

---

## Configuration & Preferences (`GSettings` & `prefs.js`)

- **Schema ID:** `org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp`
- **Schema Path:** `/org/gnome/shell/extensions/com/github/kyleabaker/gnome-magic-lamp/`
- **Schema File:** `schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml`

| Key              | Property in `data.js` | GVariant Type | Default     | Constraint (`schema` & `data.js`)              | `prefs.js` Group & Control                      | Binding Mechanism                                |
| :--------------- | :-------------------- | :------------ | :---------- | :--------------------------------------------- | :---------------------------------------------- | :----------------------------------------------- |
| `effect`         | `EFFECT`              | `s`           | `"default"` | Choices: `"default"`, `"sine"`                 | Animation → `Adw.ComboRow` (`Gtk.StringList`)   | `notify::selected` + `settings::changed::effect` |
| `duration`       | `DURATION`            | `d`           | `400`       | Range: `100.0`–`1000.0` ms                     | Animation → `Adw.ActionRow` + `Gtk.Scale`       | `Gio.Settings.bind` on `Gtk.Adjustment::value`   |
| `ease-out`       | `EASE_OUT`            | `b`           | `false`     | Boolean                                        | Animation → `Adw.SwitchRow`                     | `Gio.Settings.bind` on `active`                  |
| `x-tiles`        | `X_TILES`             | `d`           | `20.0`      | Range: `3.0`–`50.0` (rounded to int in effect) | Tile Resolution → `Adw.ActionRow` + `Gtk.Scale` | `Gio.Settings.bind` on `Gtk.Adjustment::value`   |
| `y-tiles`        | `Y_TILES`             | `d`           | `20.0`      | Range: `3.0`–`50.0` (rounded to int in effect) | Tile Resolution → `Adw.ActionRow` + `Gtk.Scale` | `Gio.Settings.bind` on `Gtk.Adjustment::value`   |
| `enable-logging` | `ENABLE_LOGGING`      | `b`           | `false`     | Boolean                                        | Diagnostics → `Adw.SwitchRow`                   | `Gio.Settings.bind` on `active`                  |

### Preferences Window Lifecycle

- `Prefs.fillPreferencesWindow(window)` constructs all widgets as local variables (none are stored on `this`).
- A **Restore Default Configuration** `Adw.ActionRow` in the `Diagnostics` group resets all keys dynamically via `settings.settings_schema.list_keys()` + `settings.reset(key)` (with a fallback loop over `DEFAULT_SETTINGS` when `reset` is absent in mocks).
- When `settings.bind` is unavailable (e.g., simplified test mocks), controls fall back to signal-based two-way sync via `changed`.
- The `settings` `'changed'` signal handler is disconnected on `window::close-request`.

---

## Testing, Packaging & CI/CD Architecture

### Verification Layers

| Layer                     | Command                                                                  | Runtime                  | Scope                                                                                                                                                                                                                                                       |
| :------------------------ | :----------------------------------------------------------------------- | :----------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Formatting**            | `npx prettier --check '**/*.{js,ts,xml,html,json,css,scss,yaml,yml,md}'` | Node.js                  | Code, XML schema (`@prettier/plugin-xml`), YAML, JSON, and Markdown formatting                                                                                                                                                                              |
| **Linting**               | `npm run lint`                                                           | Node.js (ESLint 10)      | `ecmaVersion: 2022`, ESM rules, `prettier/prettier` enforced as error                                                                                                                                                                                       |
| **Unit Tests**            | `npm test`                                                               | Node.js (`>= 22.15.0`)   | `tests/*.test.js` using `tests/helpers/gjs-env.js` (`node:module` `registerHooks`) to mock `gi://*` and `resource://*` modules                                                                                                                              |
| **Property / Fuzz Tests** | `npm run test:fuzz`                                                      | `gjs -m`                 | `tools/fuzz-gjs.js` — deterministic Mulberry32 PRNG (`FUZZ_SEED`) verifying `easeOutCubic` bounds/monotonicity, compiled `Gio.Settings` with `Gio.memory_settings_backend_new()`, `findDashIconForWindow` resilience, and WM hook patch/restore idempotence |
| **Smoke & Bundle Checks** | `npm run test:smoke` / `./tools/smoke-test --check-bundle`               | Bash + `gjs` + `python3` | `metadata.json` schema & UUID regex, strict `glib-compile-schemas`, GJS ESM imports of pure modules, `.zip` size limit (`<= 100 KB`), required bundle entries, and absence of excluded files (`schemas/gschemas.compiled`, tests, dev configs)              |

### Developer Scripts & Build Pipeline

| File                      | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                           |
| :------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tools/Makefile`          | Orchestrates `check`, `format`, `lint`, `test`, `schemas` (`glib-compile-schemas --strict`), `clean`, `build`, `zip`, `smoke`, and `install`. Copies explicit `DIST_FILES` (`schemas src extension.js LICENSE metadata.json prefs.js`) into `dist/`, excludes `schemas/gschemas.compiled` from the `.zip` (`gnome-extensions install` compiles `.gschema.xml` on install), and runs `./tools/smoke-test --check-bundle`. |
| `tools/build`             | Runs `npm ci --ignore-scripts && make -f tools/Makefile install`.                                                                                                                                                                                                                                                                                                                                                        |
| `tools/update`            | Standalone manual dependency updater: `ncu -u`, `npm install --ignore-scripts`, and `npm run format`.                                                                                                                                                                                                                                                                                                                    |
| `tools/logs`              | Validates UUID from `metadata.json`, prints `gnome-extensions info`, and tails `journalctl /usr/bin/gnome-shell -f`.                                                                                                                                                                                                                                                                                                     |
| `tools/setup-dev-symlink` | Validates UUID from `metadata.json` and symlinks `$PWD` into `~/.local/share/gnome-shell/extensions/$UUID`.                                                                                                                                                                                                                                                                                                              |
| `tools/smoke-test`        | Validates metadata, strict GSettings compilation, GJS ESM module loading, and (with `--check-bundle`) the packaged `.zip`.                                                                                                                                                                                                                                                                                               |
| `tools/fuzz-gjs.js`       | Standalone GJS property-testing and fuzz harness.                                                                                                                                                                                                                                                                                                                                                                        |

### GitHub Actions Workflows

```mermaid
flowchart LR
    PUSH["Push (all branches) or PR to main"] --> CI["ci.yaml (contents: read)"]
    TAG["Push tag v*"] --> REL["release.yaml (contents: read)"]
    CI -->|"workflow_call"| VAB["verify-and-build.yaml (lint, test, fuzz, build, smoke)"]
    REL -->|"workflow_call"| VAB
    VAB -->|"Artifact plus validated uuid and version"| PUB["release job (contents: write, gh release create)"]
```

- All third-party/GitHub actions (`actions/checkout`, `actions/setup-node`, `actions/upload-artifact`) are pinned to full 40-character commit SHAs.
- Dependencies are installed with `npm ci --ignore-scripts`.
- Workflow outputs (`uuid`, `version`) are regex-validated before being appended to `"$GITHUB_OUTPUT"`.
- Releases are published directly via the preinstalled `gh` CLI (`gh release create`).
