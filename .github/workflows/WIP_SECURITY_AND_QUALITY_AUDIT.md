Ran list repository files
Ran list all project files excluding node_modules
Analyzed metadata.json:L1-9
Analyzed extension.js:L1-270
Analyzed prefs.js:L1-288
Analyzed org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml:L1-52

I have inventoried the repository layout and examined `metadata.json`, `extension.js`, `prefs.js`, and the GSettings schema. Next, I am auditing all runtime modules under `src/` to analyze the deformation effects, window manager monkey-patching, settings bindings, and logging helpers.

Analyzed common.js:L1-618
Analyzed minimize.js:L1-84
Analyzed unminimize.js:L1-98
Analyzed data.js:L1-96
Analyzed common.js:L1-40
Analyzed logger.js:L1-60
Analyzed shellCompat.js:L1-250

I have audited all core runtime modules under `src/` (`common.js`, `minimize.js`, `unminimize.js`, `data.js`, `logger.js`, and `shellCompat.js`). Next, I am inspecting the build scripts, developer tools, CI/release workflows, tests, and packaging artifacts (`dist/` and `.zip` contents) against EGO packaging and security standards.

Analyzed README.md:L1-114
Analyzed package.json:L1-36
Analyzed eslint.config.js:L1-36
Analyzed .gitignore:L1-45
Analyzed Makefile:L1-132
Analyzed build:L1-4
Analyzed build-deprecated:L1-83
Analyzed logs:L1-10
Analyzed setup-dev-symlink:L1-8
Analyzed smoke-test:L1-111
Analyzed update:L1-18
Analyzed ci.yaml:L1-49
Analyzed release.yaml:L1-66
Analyzed .prettierrc:L1-20
Analyzed gjs-env.js:L1-519
Analyzed effects.test.js:L1-408
Analyzed extension-prefs.test.js:L1-369
Analyzed shell-compat.test.js:L1-246
Analyzed utils.test.js:L1-160
Analyzed LICENSE:L1-40
Analyzed git-diff.tmp:L1-100
Ran check git status, tracked files, and zip bundle contents

I have completed auditing the build scripts, CI/release workflows, test suite, and `.zip` bundle contents, and verified all findings against the repository source files. Below is the complete security, architecture, and EGO compliance audit report.

# GNOME Magic Lamp — Security, Architecture & EGO Compliance Audit

**Audited Repository:** `gnome-magic-lamp` (`gnome-magic-lamp@kyleabaker.github.com`)  
**Target GNOME Shell Versions Declared:** `["49", "50", "51"]` ([metadata.json:7](file:///home/kylebaker/dev/git/gnome-magic-lamp/metadata.json#L7))  
**Runtime Footprint:** Pure compositor animation extension (`Clutter.DeformEffect`) + GTK4/Libadwaita preferences dialog (`ExtensionPreferences`), with Node/GJS test suite, Make/Bash packaging tools, and GitHub Actions CI/release workflows.

---

### 1. Executive Threat Model & Attack Surface Map

#### Trust Boundaries

1. **Unprivileged Wayland / X11 Client Windows -> Privileged `gnome-shell` Compositor Process:**
   - `gnome-shell` runs unsandboxed with full user-session authority (access to all surfaces, input grabs, Polkit modal dialogs in `Main.modalDialogGroup`, clipboard, screenshots, and screen-shield state).
   - Untrusted client applications (including sandboxed Flatpaks, XWayland apps, and remote web content rendered in browsers) cross into this extension whenever they trigger window `minimize`/`unminimize` transitions, set client-controlled window titles (`Meta.Window.get_title()`), set X11/Wayland taskbar icon hints (`Meta.Window.get_icon_geometry()`), or map/unmap windows rapidly ([extension.js:106-127](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L106-L127), [extension.js:192-220](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L192-L220)).
2. **Same-UID `dconf` / `GSettings` Store & `prefs.js` Subprocess -> `gnome-shell` Compositor:**
   - `prefs.js` executes in the separate `org.gnome.Shell.Extensions` GTK4 process and communicates with `extension.js` exclusively via `Gio.Settings` (`dconf`) under `/org/gnome/shell/extensions/com/github/kyleabaker/gnome-magic-lamp/` ([schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml:4-5](file:///home/kylebaker/dev/git/gnome-magic-lamp/schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml#L4-L5)). Any same-UID process lacking schema/UI constraints can write raw `GVariant` values directly into `dconf` (`effect`, `duration`, `ease-out`, `x-tiles`, `y-tiles`, `enable-logging`).
3. **`gnome-shell` Console Logger -> Persistent System Journal (`systemd-journald`) & Developer Terminals:**
   - `console.log`/`warn`/`error` calls in [src/utils/logger.js:31-60](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/logger.js#L31-L60) write into `journald` (often persisted unencrypted on disk under `/var/log/journal` and tailed live via `journalctl /usr/bin/gnome-shell -f` in [tools/logs:10](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/logs#L10)).
4. **External Supply Chain (npm Registry & GitHub Actions) -> Developer Workstation & Release `.zip` Asset:**
   - Build/release scripts ([tools/build:4](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/build#L4), [tools/update:8-15](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/update#L8-L15), [.github/workflows/ci.yaml:13-49](file:///home/kylebaker/dev/git/gnome-magic-lamp/.github/workflows/ci.yaml#L13-L49), [.github/workflows/release.yaml:15-66](file:///home/kylebaker/dev/git/gnome-magic-lamp/.github/workflows/release.yaml#L15-L66), [README.md:16-22](file:///home/kylebaker/dev/git/gnome-magic-lamp/README.md#L16-L22)) package and install code directly into `~/.local/share/gnome-shell/extensions/`, where `gnome-shell` loads it with full compositor privileges.

#### Entry Points Inventory

| Surface Category                                     | Presence in Runtime (`extension.js`, `prefs.js`, `src/**`)                                                                                                                                | Presence in Tooling / Repo (`tools/**`, `.github/**`, `README.md`)                         | Exact Locations                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| :--------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Window Manager Signals**                           | `global.window_manager` (`Shell.WM`) `'minimize'`, `'unminimize'`                                                                                                                         | None                                                                                       | [extension.js:106-127](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L106-L127)                                                                                                                                                                                                                                                                                                                                                                                     |
| **Window Metadata / Hints**                          | `meta_window.get_title()`, `get_icon_geometry()`, `get_monitor()`, `get_pid()`, `minimized`; `actor.get_x()`, `get_y()`, `get_size()`                                                     | None                                                                                       | [extension.js:184-224](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L184-L224), [src/abstract/common.js:181-193](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L181-L193), [src/utils/shellCompat.js:212-215](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L212-L215)                                                                                                                                         |
| **Layout / Dash State**                              | `Main.layoutManager` (`'monitors-changed'`, `monitors`, `primaryMonitor`), `Main.overview.dash` (`_box`, `_dashContainer`, `_redisplay`), `global.display.get_current_layout_direction()` | None                                                                                       | [src/abstract/common.js:182-186](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L182-L186), [src/abstract/common.js:231-233](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L231-L233), [src/abstract/common.js:306-307](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L306-L307), [src/utils/shellCompat.js:193-247](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L193-L247) |
| **`GSettings` / `prefs.js` IPC**                     | `effect` (`s`), `duration` (`d`), `ease-out` (`b`), `x-tiles` (`d`), `y-tiles` (`d`), `enable-logging` (`b`)                                                                              | Validated in `smoke-test`                                                                  | [src/settings/data.js:51-96](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/settings/data.js#L51-L96), [prefs.js:50-116](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L50-L116), [tools/smoke-test:26-39](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/smoke-test#L26-L39)                                                                                                                                                                               |
| **Custom D-Bus Services / Proxies**                  | **None**                                                                                                                                                                                  | **None**                                                                                   | N/A                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Network (`Soup` / HTTP / WS)**                     | **None**                                                                                                                                                                                  | `curl` GitHub API in `README.md`; `npm` / GitHub Actions                                   | [README.md:17-21](file:///home/kylebaker/dev/git/gnome-magic-lamp/README.md#L17-L21), [tools/update:8-15](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/update#L8-L15)                                                                                                                                                                                                                                                                                                     |
| **Subprocesses (`Gio.Subprocess` / `GLib.spawn_*`)** | **None**                                                                                                                                                                                  | Bash/Makefile `jq`, `zip`, `glib-compile-schemas`, `gnome-extensions`, `gjs`, `python3`    | [tools/Makefile:53-131](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/Makefile#L53-L131), [tools/smoke-test:10-108](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/smoke-test#L10-L108)                                                                                                                                                                                                                                                                             |
| **Filesystem Reads/Writes &Clipboard/Notifications** | **None** (no `Gio.File`, clipboard, or notification listeners in runtime)                                                                                                                 | Writes `dist/`, `schemas/gschemas.compiled`, `~/.local/share/gnome-shell/extensions/$UUID` | [tools/Makefile:95-121](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/Makefile#L95-L121), [tools/setup-dev-symlink:7-8](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/setup-dev-symlink#L7-L8)                                                                                                                                                                                                                                                                     |

#### Session Mode Exposure (`metadata.json`)

- [metadata.json:1-9](file:///home/kylebaker/dev/git/gnome-magic-lamp/metadata.json#L1-L9) omits `"session-modes"`, which GNOME Shell defaults to `["user"]`. `unlock-dialog` is **not** declared, so GNOME Shell automatically calls `disable()` before locking the screen and `enable()` upon unlocking.
- **Lock-Screen Boundary Risk Identified:** Even without `"unlock-dialog"` in `metadata.json`, `disable()` executes _at_ the lock-screen transition. Because [extension.js:71-85](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L71-L85) disconnects window signals _before_ running unguarded `effect.destroy()` calls without `try/finally` before `this._restoreWindowManager()`, an exception during effect teardown aborts `disable()` mid-flight and leaves `Main.wm._shouldAnimateActor` and `Main.wm._shellwm.completed_minimize`/`completed_unminimize` monkey-patched while locked (`unlock-dialog`) and across subsequent unlocks (see `[HIGH-01]`).

---

### 2. Adversarial Security Audit (Attacker's Perspective)

#### Injection & Command Execution

- **Runtime JS (`extension.js`, `prefs.js`, `src/**`):** Zero `GLib.spawn_*`, `Gio.Subprocess`, `eval()`, `new Function()`, dynamic `import()`, SQL, CSS injection, or Pango markup (`set_markup`) exist in runtime extension code. `prefs.js` passes static string literals to `set_title()` and `append_text()`.
- **Log / Terminal Escape Injection:** Client-controlled `actor.meta_window.get_title()` is interpolated raw into `logger.log(...)` -> `console.log(...)` at 4 call sites in [extension.js:197-240](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L197-L240), allowing embedded `\n`, `\r`, and ANSI/OSC escape sequences to forge journal lines or inject terminal sequences when developers run `./tools/logs` (`[HIGH-06]`).
- **Build / CI Script Injection & Pre-Install Code Execution:**
  - `./tools/build` ([tools/build:4](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/build#L4)) chains `./tools/update` (`ncu -u` + `npm install` without `--ignore-scripts`) directly into `make -f tools/Makefile install`, executing arbitrary npm `postinstall` scripts from brand-new major registry releases before deploying the extension into `gnome-shell` (`[CRIT-02]`).
  - Unescaped `echo "uuid=$UUID" >> $GITHUB_OUTPUT` in [.github/workflows/release.yaml:51-52](file:///home/kylebaker/dev/git/gnome-magic-lamp/.github/workflows/release.yaml#L51-L52) and unvalidated `$UUID` symlink creation in [tools/setup-dev-symlink:8](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/setup-dev-symlink#L8) permit workflow output injection and `../` symlink traversal if `metadata.json` is untrusted (`[MED-07]`, `[MED-08]`).

#### Auth, Privilege & Boundary Bypasses

- **Compositor Z-Order & Workspace Isolation Bypass (Polkit Modal UI Redressing):**
  - `AbstractCommonMagicLampEffect.vfunc_set_actor` ([src/abstract/common.js:199-207](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L199-L207)) removes `Meta.WindowActor` from `global.window_group` and appends it to the **top** of `Main.uiGroup` (`Main.uiGroup.add_child(actor)`), placing client windows **above `Main.panelBox` and `Main.modalDialogGroup` (Polkit authentication prompts and system modal dialogs)**.
  - Simultaneously, `wrappedShouldAnimateActor` ([src/utils/shellCompat.js:57-66](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L57-L66)) suppresses GNOME Shell's `_shouldAnimateActor` check, and `_handleWindowTransition` ([extension.js:130-169](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L130-L169)) never checks `Main.modalCount`, `St.Settings.get().enable_animations`, or `meta_window.located_on_workspace(...)`. A background app can repeatedly minimize/unminimize to visually paint deformed client textures directly over an active Polkit authentication dialog or pull a window from an inactive workspace onto the active screen (`[CRIT-01]`).
- **Sensitive Window Title Persistence:** When `enable-logging` is enabled (which any same-UID process can toggle silently via `gsettings`), all minimized/unminimized window titles (incognito browser tabs, password vault entry titles, private messages) are persisted to `journald` (`[HIGH-06]`).

#### Malformed & Hostile Inputs

- **Unconstrained GSettings Schema (`dconf`):** [schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml:7-50](file:///home/kylebaker/dev/git/gnome-magic-lamp/schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml#L7-L50) omits `<choices>` on `effect` and `<range>` on `duration`, `x-tiles`, and `y-tiles` (`[MED-05]`).
- **Compositor Main-Thread DoS:** `common.js` clamps `X_TILES`/`Y_TILES` to `100` (not `SETTING_RANGES.*.max` of `50`) and `DURATION` to `10000` ms (scaled up to `15000` ms), imposes **zero limit on concurrent animated windows**, and synchronously triggers `Main.overview.dash._redisplay()` on every transition (`[HIGH-02]`). A client opening 20 windows and minimizing them together drives `> 200,000` C-to-GJS `vfunc_deform_vertex` FFI calls per frame (`> 24M/sec` at 120 Hz) plus 20 synchronous Dash rebuilds on the Mutter main thread.
- **Unchecked `v.tx`/`v.ty` Finity & Left/Top Boundary Snap:** `vfunc_deform_vertex` checks `w` and `h` finity but does not check `Number.isFinite(v.tx)` or `Number.isFinite(v.ty)`, and `_deformLeft`/`_deformTop` omit `* this.k` on their icon-dimension interpolation term (`[MED-03]`).

#### Race Conditions & Async Lifecycle Flaws

- **Missing `Shell.WM::kill-window-effects` & `Clutter.Actor::destroy` Listeners:** Closing or destroying a window mid-animation leaves `Clutter.Timeline` running on a dying actor reparented to `Main.uiGroup`, risks orphaning the actor (`parent === null`) if `_originalParent.add_child` throws after `Main.uiGroup.remove_child`, and invokes `meta_window.unminimize()` on an unmanaging window (`[HIGH-04]`).
- **Double `completed_minimize` / `completed_unminimize` Call on Mid-Attach Failure:** If `vfunc_set_actor` throws after `super.vfunc_set_actor(actor)` ([src/abstract/common.js:176](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L176)), `catch (err)` in [extension.js:161-168](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L161-L168) invokes `effect.destroy()` (calling `completeWindowManager*` #1) and then `completeFallback(Main.wm, actor)` (calling `completeWindowManager*` #2), underflowing Mutter's `minimize_in_progress` counter (`[HIGH-03]`).
- **Unguarded `disable()` Teardown Order:** Exception in `effect.destroy()` skips `this._restoreWindowManager()` after `_disconnectWindowSignals()` already ran (`[HIGH-01]`).

#### Vulnerability Chaining Analysis

1. **Chain A (`[MED-05]` + `[MED-02]` -> `[CRIT-01]` & `[HIGH-02]`): Privileged Modal UI Redressing & Compositor Freeze**
   - **Step 1:** [schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml:16-44](file:///home/kylebaker/dev/git/gnome-magic-lamp/schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml#L16-L44) enforces no `<range>` limits, and [src/abstract/common.js:133-155](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L133-L155) permits `DURATION` up to `10000` ms (`15000` ms after `1.5x` `scaleFactor` at [src/abstract/common.js:213-214](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L213-L214)) and `100x100` mesh tiles.
   - **Step 2:** [src/utils/shellCompat.js:57-66](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L57-L66) suppresses `Main.wm._shouldAnimateActor`, while [extension.js:130-161](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L130-L161) omits `Main.modalCount`, workspace-membership, and `enable-animations` checks, calling `actor.show?.()` at [extension.js:143](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L143).
   - **Step 3:** [src/abstract/common.js:205-206](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L205-L206) executes `Main.uiGroup.add_child(actor)`, elevating an untrusted client window above `Main.modalDialogGroup` (Polkit root prompt) and `Main.panelBox`, while [src/utils/shellCompat.js:204](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L204) forces synchronous `dash._redisplay()` on every cycle.

2. **Chain B (`[HIGH-04]` -> `[HIGH-01]`): Mid-Transition Unmanaged Window -> Broken Lock-Screen `disable()` -> Permanent Session-Wide Window Freeze**
   - **Step 1:** An `unminimize` animation is active on a closing/unmanaging window when GNOME Shell enters `unlock-dialog` and invokes `disable()` ([extension.js:68](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L68)).
   - **Step 2:** [extension.js:71](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L71) disconnects `'minimize'` and `'unminimize'` signals, then [extension.js:74](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L74) calls `this._removeEffects(actor)` with default `skipMetaUnminimize = false` ([extension.js:258](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L258)), causing [src/effects/unminimize.js:71](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/effects/unminimize.js#L71) (`actor.meta_window.unminimize()`) or [src/utils/shellCompat.js:168](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L168) to throw synchronously.
   - **Step 3:** Because [extension.js:73-85](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L73-L85) lacks `try/finally`, `this._restoreWindowManager()` at line 85 never executes; `shellwm.completed_minimize = () => {}` and `completed_unminimize = () => {}` ([src/utils/shellCompat.js:90](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L90), [src/utils/shellCompat.js:102](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L102)) remain active on the lock screen and after unlock with zero handlers left to complete transitions.

3. **Chain C (`[MED-05]` -> `[HIGH-06]`): Silent `enable-logging` Activation -> Persistent Window Title Exfiltration & Log Forgery**
   - **Step 1:** Any local process flips `enable-logging` to `true` via `dconf`/`gsettings` (or the user enables it in `prefs.js` at [prefs.js:106-110](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L106-L110)).
   - **Step 2:** [extension.js:192](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L192) reads untrusted `actor.meta_window.get_title?.()` and passes it unsanitized at [extension.js:197-200](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L197-L200), [extension.js:210-213](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L210-L213), [extension.js:229-232](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L229-L232), and [extension.js:237-240](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L237-L240) into [src/utils/logger.js:32-35](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/logger.js#L32-L35), persisting private titles to `journald` and injecting raw control characters into [tools/logs:10](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/logs#L10).

4. **Chain D (`tools/build` -> `tools/update` -> `tools/Makefile`): Blind Major Semver Upgrade -> Compositor Code Execution (`[CRIT-02]`)**
   - **Step 1:** Developer runs `./tools/build` ([tools/build:4](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/build#L4)).
   - **Step 2:** [tools/update:12-15](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/update#L12-L15) runs `ncu -u` and `npm install`, pulling unreviewed latest major releases from npm and executing their install scripts.
   - **Step 3:** [tools/Makefile:129-131](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/Makefile#L129-L131) immediately packages, force-installs, and enables the extension inside `gnome-shell`.

---

### 3. Fuzzing & Edge-Case Input Analysis

#### High-Risk Fuzz Targets

1. **`AbstractCommonMagicLampEffect.prototype.vfunc_deform_vertex(w, h, v)` & `_deformLeft` / `_deformTop` / `_deformRight` / `_deformBottom`** ([src/abstract/common.js:450-617](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L450-L617))
   - **Why Fuzz-Worthy:** Hot-path numerical mesh deformation writing directly to `Clutter.Vertex` (`v.x`, `v.y`) passed to Cogl/GPU vertex buffers. Any `NaN`/`Infinity` corrupts rendering, and boundary discontinuities cause visible frame snaps.
   - **Malformed Input Classes:** `v.tx` / `v.ty` in `{NaN, ±Infinity, -0, -1, 2, Number.EPSILON, 1e-308, 1e308}`; `w` / `h` at `{0, -1, 1e-9, Number.MAX_SAFE_INTEGER}`; zero-crossing window/icon coordinates where `window.width - icon.width + windowRelX * k` approaches `±1e-4` (`safeDenom` cliff); boundary invariant check `progress === 0` (minimize) and `progress === 1` (unminimize) requiring `|v.x - v.tx * w| < 1e-6` and `|v.y - v.ty * h| < 1e-6`.
2. **`AbstractCommonMagicLampEffect.prototype._init(params)` & `sanitizeNumber` / `toFiniteNumber` / `_initializeIconPosition` / `_determineIconSide`** ([src/abstract/common.js:51-70](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L51-L70), [src/abstract/common.js:90-162](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L90-L162), [src/abstract/common.js:238-355](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L238-L355))
   - **Why Fuzz-Worthy:** Deserializes untrusted `GSettings` values, `getIcon()` rectangles, and multi-monitor/HiDPI/RTL monitor geometries.
   - **Malformed Input Classes:** Booleans (`true`/`false`), objects with throwing `valueOf()`, huge strings (`'9'.repeat(10000)`), negative zero `-0`, subnormal floats, `monitors = []`, negative monitor origins (`x: -3840, y: -2160`), zero-area monitors (`width: 0, height: 0`), overlapping monitors, icons smaller than `EPSILON` (`40px`) on ultra-small monitors (`width: 32`).
3. **`createSettingsData(settings)`** ([src/settings/data.js:51-96](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/settings/data.js#L51-L96))
   - **Why Fuzz-Worthy:** Marshals values across GJS -> `Gio.Settings` (`GVariant` `'s'`, `'d'`, `'b'`).
   - **Malformed Input Classes:** Embedded NUL bytes `'\0'` in `'effect'` string (GJS `set_string` truncates or throws on NUL bytes in C UTF-8 conversion), `Symbol()`, `BigInt(1)` (`Number(1n)` vs `String(Symbol())` throwing `TypeError`), `NaN`, `±Infinity`, `null`, `undefined`, oversized UTF-8/surrogate-pair strings.
4. **`findDashIconForWindow(overview, windowTracker, metaWindow, isLoggingEnabled)`** ([src/utils/shellCompat.js:185-250](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L185-L250))
   - **Why Fuzz-Worthy:** Probes undocumented private GNOME Shell objects (`dash._box`, `_delegate.app`) and untrusted `metaWindow` PIDs/positions.
   - **Malformed Input Classes:** `get_pid()` returning `{-1, 0, NaN, 2147483648}`, `get_pids()` returning `null` or non-array, `get_transformed_position()` returning `[0, 0]`, `[NaN, 100]`, `[]`, or throwing GJS disposed-object errors, `dashBox.get_children()` containing `null` or thousands of elements.
5. **`GnomeMagicLampExtension.prototype._handleWindowTransition` & `disable()`** ([extension.js:68-87](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L68-L87), [extension.js:130-169](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L130-L169))
   - **Why Fuzz-Worthy:** Stateful transition machine managing Mutter's strict 1-for-1 `completed_minimize` / `completed_unminimize` invariant across rapid interleavings.
   - **Malformed Input Classes:** Randomized event sequences `{minimize, unminimize, overview-show, overview-hide, monitors-changed, actor-destroy, disable, enable}` asserting `completed_minimize_calls === minimize_emissions` and `completed_unminimize_calls === unminimize_emissions` (never `0` and never `2` per emission!).

#### Defensive Standalone GJS Property-Testing & Fuzzing Harness Outline (`tools/fuzz-gjs.js`)

This standalone harness runs directly under local CI (`gjs -m tools/fuzz-gjs.js`) using real `Gio.Settings` + `GVariant` and deterministic PRNG property checks without needing a live Mutter display server:

```js
#!/usr/bin/env -S gjs -m
// Defensive CI/QA property & fuzz harness for gnome-magic-lamp pure logic & GSettings schema
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import { easeOutCubic } from '../src/utils/common.js';
import {
  createSettingsData,
  DEFAULT_SETTINGS,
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

const rng = makeRng(Number(GLib.getenv('FUZZ_SEED') || 0x5eedcafe));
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
  NaN,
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
      return NaN;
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
      if (name === 'DURATION' || name === 'X_TILES' || name === 'Y_TILES') {
        assert(
          Number.isFinite(readBack),
          `${name}.get() returned non-finite: ${readBack}`
        );
      }
    }
  }
} finally {
  // Clean temporary compiled schema directory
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

  const overview = {
    dash: {
      _redisplay: () => {
        if (rng() < 0.1) throw new Error('redisplay fault');
      },
      _box: {
        get_children: () => [
          null,
          {},
          {
            _delegate: {
              app: { get_id: () => null, get_pids: () => [-1, 0, 42] },
            },
            get_transformed_position: () =>
              rng() < 0.2 ? [NaN, Infinity] : [x, y],
            get_width: () => w,
            get_height: () => h,
          },
        ],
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
const wm = {
  _shouldAnimateActor: () => true,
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

print('[FUZZ] All property invariants passed.');
```

---

### 4. Consolidated Findings by Severity

#### CRITICAL

- **ID & Title:** `[CRIT-01] Privileged Shell Modal & Workspace Boundary Bypass via Unconditional Main.uiGroup Reparenting and Suppressed _shouldAnimateActor`
- **Location:** [src/abstract/common.js:199-207](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L199-L207), [extension.js:130-161](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L130-L161), [src/utils/shellCompat.js:57-68](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L57-L68), [src/abstract/common.js:133-138](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L133-L138)
- **Verbatim Evidence:**

```js
// src/abstract/common.js:199-207
this._originalParent = actor.get_parent();
if (
  this._originalParent &&
  Main.uiGroup &&
  this._originalParent !== Main.uiGroup
) {
  this._originalParent.remove_child(actor);
  Main.uiGroup.add_child(actor);
}

// extension.js:142-148
this._removeEffects(actor, { skipMetaUnminimize });
if (showBeforeEffect) actor.show?.();

if (Main.overview?.visible) {
  completeFallback(Main.wm, actor);
  return;
}
```

- **Mechanism & Impact:** `wrappedShouldAnimateActor` ([src/utils/shellCompat.js:57-66](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L57-L66)) suppresses GNOME Shell's `WindowManager._shouldAnimateActor`, and `_handleWindowTransition` ([extension.js:130-161](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L130-L161)) only checks `Main.overview?.visible` — skipping `Main.modalCount > 0`, `St.Settings.get().enable_animations`, window type filtering, and active-workspace membership (`meta_window.located_on_workspace`). `vfunc_set_actor` then appends `actor` as the topmost child of `Main.uiGroup` (`Main.uiGroup.add_child(actor)`), rendering untrusted client windows **above `Main.panelBox` and `Main.modalDialogGroup` (Polkit authentication dialogs and system modal prompts)** for up to `1,500 ms` per cycle (or `15,000 ms` if `duration` is set to `10000` in `dconf`), and pulling background windows from inactive workspaces directly onto the user's active screen. An unprivileged client toggling minimize/unminimize in a loop during a Polkit modal prompt can visually overlay/spoof the privileged dialog (UI redressing) while also violating GNOME's `enable-animations` accessibility setting.
- **Remediation:** Gate transitions on `Main.modalCount === 0`, `St.Settings.get().enable_animations`, active workspace membership, and `actor.get_texture()`, and insert the actor _below_ `Main.modalDialogGroup` / `Main.panelBox` (or keep it inside `global.top_window_group` instead of appending above modal Chrome in `Main.uiGroup`):

```diff
--- a/extension.js
+++ b/extension.js
@@ -26,6 +26,7 @@

 import Shell from 'gi://Shell';
+import St from 'gi://St';

 import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

@@ -139,10 +140,26 @@ export default class GnomeMagicLampExtension extends Extension {
   ) {
     if (!actor) return;

     this._removeEffects(actor, { skipMetaUnminimize });
+
+    const activeWs = global.workspace_manager?.get_active_workspace?.();
+    const onActiveWs =
+      !activeWs ||
+      actor.meta_window?.is_on_all_workspaces?.() ||
+      actor.meta_window?.located_on_workspace?.(activeWs);
+    const animationsEnabled =
+      St.Settings.get?.()?.enable_animations ?? true;
+
     if (
       Main.overview?.visible ||
+      (Main.modalCount ?? 0) > 0 ||
+      !animationsEnabled ||
+      !onActiveWs
     ) {
+      if (showBeforeEffect && onActiveWs) actor.show?.();
       completeFallback(Main.wm, actor);
       return;
     }
+
+    if (showBeforeEffect) actor.show?.();
```

```diff
--- a/src/abstract/common.js
+++ b/src/abstract/common.js
@@ -203,7 +203,11 @@ export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
       this._originalParent !== Main.uiGroup
     ) {
       this._originalParent.remove_child(actor);
-      Main.uiGroup.add_child(actor);
+      if (Main.modalDialogGroup?.get_parent?.() === Main.uiGroup) {
+        Main.uiGroup.insert_child_below(actor, Main.modalDialogGroup);
+      } else {
+        Main.uiGroup.add_child(actor);
+      }
     }
```

---

- **ID & Title:** `[CRIT-02] Developer Build Script Chains Blind Major npm Upgrade and Unsandboxed Install Scripts Directly into Compositor Extension Deployment`
- **Location:** [tools/build:1-4](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/build#L1-L4), [tools/update:8-15](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/update#L8-L15), [tools/Makefile:126-132](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/Makefile#L126-L132)
- **Verbatim Evidence:**

```bash
# tools/build:1-4
#!/bin/bash
set -euo pipefail

./tools/update && make -f tools/Makefile install

# tools/update:11-15
# Update npm packages
ncu -u

# Update dependencies
npm install
```

- **Mechanism & Impact:** Invoking `./tools/build` unconditionally runs `./tools/update`, which executes `ncu -u` (`npm-check-updates -u`) to rewrite `package.json` across semver-breaking major versions to whatever version was most recently published on the public npm registry, immediately runs `npm install` (without `--ignore-scripts` or lockfile integrity enforcement via `npm ci`), and then runs `make -f tools/Makefile install` (`gnome-extensions install ... --force && gnome-extensions enable ...`). Any compromised or newly published malicious version in the dependency tree (`eslint`, `prettier`, `@prettier/plugin-xml`, `npm-check-updates`, or their 100+ transitive packages) executes arbitrary `preinstall`/`postinstall` shell commands as the user and can inject code into `extension.js` immediately prior to loading into `gnome-shell`.
- **Remediation:** Decouple dependency upgrades from `./tools/build`, enforce `npm ci --ignore-scripts` for builds, and pass `--ignore-scripts` during manual dependency updates:

```diff
--- a/tools/build
+++ b/tools/build
@@ -1,4 +1,4 @@
 #!/bin/bash
 set -euo pipefail

-./tools/update && make -f tools/Makefile install
+npm ci --ignore-scripts && make -f tools/Makefile install
```

```diff
--- a/tools/update
+++ b/tools/update
@@ -5,13 +5,9 @@
 set -x

 # Update npm packages and lockfile
-npm update
-npm audit fix
-
-# Update npm packages
 ncu -u

-# Update dependencies
-npm install
+# Update dependencies without running untrusted lifecycle scripts
+npm install --ignore-scripts

 # Clean code
 npm run format
```

---

#### HIGH

- **ID & Title:** `[HIGH-01] Uncaught Exception in disable() Aborts Cleanup Before _restoreWindowManager(), Leaving Shell.WM Hooks Blackholed on Lock Screen and Across Session`
- **Location:** [extension.js:68-87](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L68-L87), [extension.js:258-269](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L258-L269), [src/effects/unminimize.js:65-75](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/effects/unminimize.js#L65-L75)
- **Verbatim Evidence:**

```js
// extension.js:68-87
  disable() {
    logger.log(this.ENABLE_LOGGING, 'Extension disabled.');

    this._disconnectWindowSignals();

    global.get_window_actors?.()?.forEach((actor) => {
      if (actor) this._removeEffects(actor);
    });

    if (this._activeEffects) {
      for (const effect of [...this._activeEffects]) {
        effect.destroy();
      }
      this._activeEffects.clear();
      this._activeEffects = null;
    }

    this._restoreWindowManager();
    this.settingsData = null;
  }
```

- **Mechanism & Impact:** Whenever GNOME Shell locks the screen (`user` -> `unlock-dialog`) or the user disables the extension, `disable()` first disconnects `'minimize'`/`'unminimize'` (`line 71`), then calls `this._removeEffects(actor)` (`line 74`, with `skipMetaUnminimize = false`) and `effect.destroy()` (`line 79`) **without `try/catch` or `try/finally`**, and only calls `this._restoreWindowManager()` at `line 85`. If any actor is mid-disposal/unmanaging when `disable()` runs — e.g., `actor.meta_window.unminimize()` at [src/effects/unminimize.js:71](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/effects/unminimize.js#L71) or `shellwm.original_completed_*` throws a GJS GI error — `disable()` aborts before line 85. `Main.wm._shouldAnimateActor` and `Main.wm._shellwm.completed_minimize` / `completed_unminimize` (`() => {}`) remain monkey-patched during `unlock-dialog` and for the rest of the session with no signal handlers connected, wedging every subsequent window minimize/unminimize in Mutter. Additionally, calling `_removeEffects(actor)` without `{ skipMetaUnminimize: true }` during `disable()` can unexpectedly unminimize a minimized window during screen lock.
- **Remediation:** Isolate per-actor/per-effect teardown errors, pass `{ skipMetaUnminimize: true }` during `disable()`, and guarantee `_restoreWindowManager()` and state nulling inside a `finally` block:

```diff
--- a/extension.js
+++ b/extension.js
@@ -70,19 +70,35 @@ export default class GnomeMagicLampExtension extends Extension {

     this._disconnectWindowSignals();

-    global.get_window_actors?.()?.forEach((actor) => {
-      if (actor) this._removeEffects(actor);
-    });
-
-    if (this._activeEffects) {
-      for (const effect of [...this._activeEffects]) {
-        effect.destroy();
+    try {
+      global.get_window_actors?.()?.forEach((actor) => {
+        if (!actor) return;
+        try {
+          this._removeEffects(actor, { skipMetaUnminimize: true });
+        } catch (err) {
+          logger.error(this.ENABLE_LOGGING, '[disable] Actor cleanup failed', err);
+        }
+      });
+
+      if (this._activeEffects) {
+        for (const effect of [...this._activeEffects]) {
+          try {
+            effect._skipMetaUnminimize = true;
+            effect.destroy();
+          } catch (err) {
+            logger.error(this.ENABLE_LOGGING, '[disable] Effect destroy failed', err);
+          }
+        }
+        this._activeEffects.clear();
       }
-      this._activeEffects.clear();
+    } finally {
       this._activeEffects = null;
+      this._restoreWindowManager();
+      this.settingsData = null;
     }
-
-    this._restoreWindowManager();
-    this.settingsData = null;
   }
```

---

- **ID & Title:** `[HIGH-02] Compositor Main-Thread Freeze (DoS) via Unbounded Concurrent DeformEffects, 100x100 Mesh Override, and Synchronous dash._redisplay() on Window Floods`
- **Location:** [src/abstract/common.js:142-155](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L142-L155), [src/abstract/common.js:450-466](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L450-L466), [src/utils/shellCompat.js:203-205](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L203-L205), [extension.js:150-160](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L150-L160)
- **Verbatim Evidence:**

```js
// src/abstract/common.js:142-155
    this.X_TILES = sanitizeNumber(
      this.settingsData?.X_TILES?.get?.(),
      SETTING_RANGES.X_TILES.min,
      100,
      DEFAULT_SETTINGS.X_TILES,
      true
    );
    this.Y_TILES = sanitizeNumber(
      this.settingsData?.Y_TILES?.get?.(),
      SETTING_RANGES.Y_TILES.min,
      100,
      DEFAULT_SETTINGS.Y_TILES,
      true
    );

// src/utils/shellCompat.js:203-205
  try {
    dash._redisplay?.();
  } catch (e) {
```

- **Mechanism & Impact:** Three compounding factors execute synchronously on the single-threaded Mutter/GNOME Shell compositor main loop:
  1. `common.js:142-155` ignores `SETTING_RANGES.X_TILES.max` (`50`) and `SETTING_RANGES.Y_TILES.max` (`50`) from [src/settings/data.js:41-42](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/settings/data.js#L41-L42), permitting `100 x 100` tiles (`10,201` C-to-GJS `vfunc_deform_vertex` boxed-struct marshaling calls per actor per frame; even at `50 x 50`, `2,601` FFI calls per actor per frame).
  2. `findDashIconForWindow` ([src/utils/shellCompat.js:204](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L204)) invokes private `Main.overview.dash._redisplay()` synchronously on **every** minimize/unminimize event, bypassing GNOME Shell's `Main.queueDeferredWork` batching and forcing full Dash app/icon reconciliation per window.
  3. `_handleWindowTransition` ([extension.js:150-160](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L150-L160)) enforces **no concurrency cap** on `this._activeEffects.size`. A local client opening 25 windows and minimizing them in a burst (or "Minimize All") triggers 25 synchronous Dash rebuilds and millions of GJS vertex callbacks per second, starving frame rendering and input handling.
- **Remediation:** Enforce `SETTING_RANGES` maximums (`DURATION`, `X_TILES`, `Y_TILES`), cap concurrent active effects (e.g., `MAX_CONCURRENT_EFFECTS = 6`, falling back cleanly to `completeFallback` when exceeded), and only call `dash._redisplay()` when Dash children are currently empty/uninitialized rather than on every transition:

```diff
--- a/extension.js
+++ b/extension.js
@@ -46,6 +46,7 @@ import {

 const MINIMIZE_EFFECT_NAME = 'minimize-magic-lamp-effect';
 const UNMINIMIZE_EFFECT_NAME = 'unminimize-magic-lamp-effect';
+const MAX_CONCURRENT_EFFECTS = 6;
```

```diff
@@ -142,7 +143,10 @@ export default class GnomeMagicLampExtension extends Extension {
     this._removeEffects(actor, { skipMetaUnminimize });
     if (showBeforeEffect) actor.show?.();

-    if (Main.overview?.visible) {
+    if (
+      Main.overview?.visible ||
+      (this._activeEffects?.size ?? 0) >= MAX_CONCURRENT_EFFECTS
+    ) {
       completeFallback(Main.wm, actor);
       return;
     }
```

```diff
--- a/src/abstract/common.js
+++ b/src/abstract/common.js
@@ -132,8 +132,8 @@ export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {

     this.DURATION = sanitizeNumber(
       this.settingsData?.DURATION?.get?.(),
-      10,
-      10000,
+      SETTING_RANGES.DURATION.min,
+      SETTING_RANGES.DURATION.max,
       DEFAULT_SETTINGS.DURATION
     );
     this.EASE_OUT = Boolean(
@@ -142,14 +142,14 @@ export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
     this.X_TILES = sanitizeNumber(
       this.settingsData?.X_TILES?.get?.(),
       SETTING_RANGES.X_TILES.min,
-      100,
+      SETTING_RANGES.X_TILES.max,
       DEFAULT_SETTINGS.X_TILES,
       true
     );
     this.Y_TILES = sanitizeNumber(
       this.settingsData?.Y_TILES?.get?.(),
       SETTING_RANGES.Y_TILES.min,
-      100,
+      SETTING_RANGES.Y_TILES.max,
       DEFAULT_SETTINGS.Y_TILES,
       true
     );
```

```diff
--- a/src/utils/shellCompat.js
+++ b/src/utils/shellCompat.js
@@ -200,8 +200,10 @@ export function findDashIconForWindow(
     return null;
   }

   try {
-    dash._redisplay?.();
+    if ((dashBox.get_children()?.length ?? 0) === 0) {
+      dash._redisplay?.();
+    }
   } catch (e) {
```

---

- **ID & Title:** `[HIGH-03] Double Shell.WM Effect Completion Invocation When vfunc_set_actor Throws After super.vfunc_set_actor`
- **Location:** [extension.js:150-168](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L150-L168), [src/abstract/common.js:176-235](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L176-L235), [src/abstract/common.js:383-408](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L383-L408)
- **Verbatim Evidence:**

```js
// extension.js:150-168
let effect = null;
try {
  effect = new EffectClass({
    settingsData: this.settingsData,
    getIcon: () => this._getIcon(actor),
    onDestroy: (destroyedEffect) => {
      this._activeEffects?.delete(destroyedEffect);
    },
  });
  this._activeEffects?.add(effect);
  actor.add_effect_with_name(effectName, effect);
} catch (err) {
  if (effect) {
    this._activeEffects?.delete(effect);
    effect.destroy?.();
  }
  logger.error(this.ENABLE_LOGGING, `Failed to attach ${effectName}`, err);
  completeFallback(Main.wm, actor);
}
```

- **Mechanism & Impact:** Inside `vfunc_set_actor(actor)`, `super.vfunc_set_actor(actor)` executes at [src/abstract/common.js:176](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L176), binding `this.get_actor()` to `actor`. If any subsequent step in `vfunc_set_actor` (`set_n_tiles`, reparenting `remove_child`/`add_child`, or `new Clutter.Timeline`) throws, `catch (err)` in [extension.js:161-168](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L161-L168) calls `effect.destroy()`, which sees `const actor = this.get_actor()` as truthy and calls `this.destroy_actor(actor)` -> `completeWindowManagerMinimize`/`Unminimize` (**1st call**), and then `line 167` calls `completeFallback(Main.wm, actor)` (**2nd call**). Invoking `meta_plugin_minimize_completed` / `meta_plugin_unminimize_completed` twice for a single transition violates Mutter's strict `minimize_in_progress > 0` invariant (`g_return_if_fail`), logging critical C assertions or corrupting actor freeze counts.
- **Remediation:** Track `_completed` on each effect instance so completion is guaranteed at most once, and only invoke `completeFallback` in `catch` if `effect?._completed` is not already `true`:

```diff
--- a/src/abstract/common.js
+++ b/src/abstract/common.js
@@ -122,6 +122,7 @@ export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
     this._originalParent = null;
     this._isDestroying = false;
     this._isDetaching = false;
+    this._completed = false;
```

```diff
@@ -404,7 +405,10 @@ export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
       if (!this._isDetaching) {
         actor.remove_effect(this);
       }
-      this.destroy_actor(actor);
+      if (!this._completed) {
+        this._completed = true;
+        this.destroy_actor(actor);
+      }
     }
   }
```

```diff
--- a/extension.js
+++ b/extension.js
@@ -164,7 +164,9 @@ export default class GnomeMagicLampExtension extends Extension {
         effect.destroy?.();
       }
       logger.error(this.ENABLE_LOGGING, `Failed to attach ${effectName}`, err);
-      completeFallback(Main.wm, actor);
+      if (!effect?._completed) {
+        completeFallback(Main.wm, actor);
+      }
     }
```

---

- **ID & Title:** `[HIGH-04] Missing Shell.WM::kill-window-effects and Clutter.Actor::destroy Listeners Cause Orphaned Actors and Use-After-Unmanage Calls`
- **Location:** [extension.js:97-128](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L97-L128), [extension.js:171-181](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L171-L181), [src/abstract/common.js:199-234](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L199-L234), [src/abstract/common.js:383-408](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L383-L408), [src/effects/unminimize.js:65-75](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/effects/unminimize.js#L65-L75)
- **Verbatim Evidence:**

```js
// src/abstract/common.js:383-402
    const actor = this.get_actor();
    if (actor) {
      // Restore original parent safely before removing the effect
      if (this._originalParent && this._originalParent !== Main.uiGroup) {
        if (
          actor.get_parent() === Main.uiGroup &&
          typeof this._originalParent.add_child === 'function'
        ) {
          try {
            Main.uiGroup.remove_child(actor);
            this._originalParent.add_child(actor);
          } catch (e) {
            logger.warn(
              this.ENABLE_LOGGING,
              `[destroy] Failed to restore original parent: ${e?.message ?? e}`
            );
          }
        }
        this._originalParent = null;
      }
```

- **Mechanism & Impact:**
  1. `extension.js` connects to `'minimize'` and `'unminimize'` on `global.window_manager`, but **never connects to `'kill-window-effects'`**. Because `Main.wm._shouldAnimateActor` was forced to `false`, stock `Main.wm._killWindowEffects` never tracks the actor in `Main.wm._minimizing`/`_unminimizing`. When Mutter emits `kill-window-effects` (window closed, workspace change, fullscreen/maximize interrupt), the Magic Lamp `Clutter.Timeline` continues running on an actor reparented inside `Main.uiGroup`.
  2. `AbstractCommonMagicLampEffect` never connects to `actor.connect('destroy', ...)`. If `actor` is destroyed mid-flight, Clutter detaches effects during `clutter_actor_destroy` (`vfunc_set_actor(null)` -> `destroy()`), which attempts to reparent a destroying `Clutter.Actor` back into `this._originalParent` and calls `actor.meta_window.unminimize()` ([src/effects/unminimize.js:71](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/effects/unminimize.js#L71)) on an unmanaging `Meta.Window` (`!window->unmanaging` assertion failure).
  3. At [src/abstract/common.js:392-394](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L392-L394), `Main.uiGroup.remove_child(actor)` runs _before_ verifying `_originalParent` is not disposed (`typeof disposedGObject.add_child === 'function'` remains `true` in GJS!); if `_originalParent.add_child(actor)` throws, `catch` swallows it and leaves `actor` permanently orphaned (`parent === null`, invisible on stage).
- **Remediation:** Connect `'kill-window-effects'` on `global.window_manager` (and disconnect in `_disconnectWindowSignals()`), connect `actor.connect('destroy', ...)` in `vfunc_set_actor` so destroying actors skip reparenting and `meta_window.unminimize()`, and fall back to `global.window_group.add_child(actor)` if `_originalParent.add_child` fails:

```diff
--- a/extension.js
+++ b/extension.js
@@ -126,6 +126,12 @@ export default class GnomeMagicLampExtension extends Extension {
         });
       }
     );
+
+    this._killEffectsId = global.window_manager.connect(
+      'kill-window-effects',
+      (_wm, actor) => {
+        this._removeEffects(actor, { skipMetaUnminimize: true });
+      }
+    );
   }
```

```diff
@@ -178,5 +184,10 @@ export default class GnomeMagicLampExtension extends Extension {
       global.window_manager?.disconnect?.(this._unminimizeId);
       this._unminimizeId = null;
     }
+
+    if (this._killEffectsId) {
+      global.window_manager?.disconnect?.(this._killEffectsId);
+      this._killEffectsId = null;
+    }
   }
```

```diff
--- a/src/abstract/common.js
+++ b/src/abstract/common.js
@@ -122,6 +122,8 @@ export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
     this._originalParent = null;
     this._isDestroying = false;
     this._isDetaching = false;
+    this._actorDestroyed = false;
+    this._actorDestroyId = null;
```

```diff
@@ -232,6 +234,12 @@ export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
     this._monitorsChangedId =
       Main.layoutManager?.connect?.('monitors-changed', () => this.destroy()) ??
       null;
+    this._actorDestroyId =
+      actor.connect?.('destroy', () => {
+        this._actorDestroyed = true;
+        this._skipMetaUnminimize = true;
+        this.destroy();
+      }) ?? null;
```

```diff
@@ -382,19 +390,28 @@ export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {

     const actor = this.get_actor();
     if (actor) {
+      if (this._actorDestroyId) {
+        if (!this._actorDestroyed) actor.disconnect?.(this._actorDestroyId);
+        this._actorDestroyId = null;
+      }
+
       // Restore original parent safely before removing the effect
-      if (this._originalParent && this._originalParent !== Main.uiGroup) {
+      if (
+        !this._actorDestroyed &&
+        this._originalParent &&
+        this._originalParent !== Main.uiGroup
+      ) {
         if (
           actor.get_parent() === Main.uiGroup &&
           typeof this._originalParent.add_child === 'function'
         ) {
           try {
             Main.uiGroup.remove_child(actor);
             this._originalParent.add_child(actor);
           } catch (e) {
+            global.window_group?.add_child?.(actor);
             logger.warn(
               this.ENABLE_LOGGING,
               `[destroy] Failed to restore original parent: ${e?.message ?? e}`
             );
           }
         }
         this._originalParent = null;
       }
```

---

- **ID & Title:** `[HIGH-05] Non-Atomic Window Manager Monkey-Patching Blackholes completed_minimize / completed_unminimize When _shouldAnimateActor or window_manager.connect Is Unavailable`
- **Location:** [src/utils/shellCompat.js:52-109](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L52-L109), [extension.js:62-63](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L62-L63), [extension.js:97-104](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L97-L104)
- **Verbatim Evidence:**

```js
// src/utils/shellCompat.js:70-108
  } else {
    logger.warn(
      isLoggingEnabled,
      '[shellCompat] Main.wm._shouldAnimateActor is unavailable or changed.'
    );
  }

  const shellwm = wm._shellwm;
  if (!shellwm) {
    logger.warn(
      isLoggingEnabled,
      '[shellCompat] Main.wm._shellwm is unavailable; completion hooks not patched.'
    );
    return;
  }

  if (typeof shellwm.completed_minimize === 'function') {
    if (!shellwm.original_completed_minimize) {
      shellwm.original_completed_minimize = shellwm.completed_minimize;
    }
    shellwm.completed_minimize = () => {};
  }
```

- **Mechanism & Impact:** `patchWindowManagerHooks` patches `wm._shouldAnimateActor` independently of `shellwm.completed_minimize` and `shellwm.completed_unminimize`, and `enable()` ([extension.js:62-63](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L62-L63)) patches `Main.wm` _before_ verifying `global.window_manager.connect` succeeds ([extension.js:98-104](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L98-L104)).
  1. If `Main.wm._shouldAnimateActor` is renamed or converted to a private `#shouldAnimateActor` method in GNOME Shell 50/51 (`[UNVERIFIED API CHANGE — CONFIRM AGAINST TARGET SHELL VERSION]`), `patchWindowManagerHooks` logs a warning and **still overwrites `shellwm.completed_minimize` and `completed_unminimize` with `() => {}`**, causing stock GNOME Shell's `actor.ease(...)` animation and Magic Lamp's `DeformEffect` to fight simultaneously over the same actor while stock `_minimizeWindowDone`'s completion call is silently dropped.
  2. If `global.window_manager?.connect` is unavailable at [extension.js:98](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L98), `_connectWindowSignals` returns early _after_ `shellwm.completed_minimize`/`completed_unminimize` were already replaced with `() => {}`, hanging every window transition in the session.
- **Remediation:** Make hook installation all-or-nothing (`boolean` return): require `typeof wm._shouldAnimateActor === 'function'`, `typeof shellwm.completed_minimize === 'function'`, `typeof shellwm.completed_unminimize === 'function'`, and `typeof global.window_manager?.connect === 'function'` before mutating any `Main.wm` method, and roll back via `restoreWindowManagerHooks` if signal connection fails:

```diff
--- a/src/utils/shellCompat.js
+++ b/src/utils/shellCompat.js
@@ -41,15 +41,20 @@
  * @param {object} wm - `Main.wm` instance.
  * @param {boolean} isLoggingEnabled - Whether diagnostic logging is enabled.
+ * @returns {boolean} True when all required WM hooks were patched atomically.
  */
 export function patchWindowManagerHooks(wm, isLoggingEnabled = false) {
-  if (!wm) {
+  const shellwm = wm?._shellwm;
+  if (
+    typeof wm?._shouldAnimateActor !== 'function' ||
+    typeof shellwm?.completed_minimize !== 'function' ||
+    typeof shellwm?.completed_unminimize !== 'function'
+  ) {
     logger.warn(
       isLoggingEnabled,
-      '[shellCompat] Main.wm is unavailable; skipping window manager hooks.'
+      '[shellCompat] Required Main.wm / _shellwm hooks unavailable; skipping patch.'
     );
-    return;
+    return false;
   }
```

```diff
@@ -106,4 +111,5 @@ export function patchWindowManagerHooks(wm, isLoggingEnabled = false) {
       '[shellCompat] Main.wm._shellwm.completed_unminimize is unavailable or changed.'
     );
   }
+  return true;
 }
```

```diff
--- a/extension.js
+++ b/extension.js
@@ -60,8 +60,9 @@ export default class GnomeMagicLampExtension extends Extension {
     this.settingsData = createSettingsData(this.getSettings());
     this._activeEffects = new Set();

-    this._patchWindowManager();
-    this._connectWindowSignals();
+    if (typeof global.window_manager?.connect === 'function') {
+      if (this._patchWindowManager()) this._connectWindowSignals();
+    }

     logger.log(this.ENABLE_LOGGING, 'Extension enabled.');
   }
```

---

- **ID & Title:** `[HIGH-06] Unsanitized Client Window Titles Logged to Persistent journald Sink (Privacy Leakage & Log/ANSI Escape Injection)`
- **Location:** [extension.js:192-201](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L192-L201), [extension.js:210-213](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L210-L213), [extension.js:229-232](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L229-L232), [extension.js:237-240](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L237-L240), [src/utils/logger.js:31-60](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/logger.js#L31-L60), [tools/logs:10](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/logs#L10)
- **Verbatim Evidence:**

```js
// extension.js:192-201
const windowTitle = actor.meta_window.get_title?.() || 'Unknown Window';

// Try live dash lookup first (forces redisplay to calculate positions outside overview)
const dashIcon = this._findDashIconForActor(actor);
if (dashIcon) {
  logger.log(
    this.ENABLE_LOGGING,
    `[getIcon] "${windowTitle}" Resolved via live dash: x=${dashIcon.x}, y=${dashIcon.y}`
  );
  return dashIcon;
}
```

- **Mechanism & Impact:** All four log sites in `_getIcon` ([extension.js:197-200](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L197-L200), [extension.js:210-213](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L210-L213), [extension.js:229-232](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L229-L232), [extension.js:237-240](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L237-L240)) interpolate untrusted `actor.meta_window.get_title()` (also fetched unconditionally at `line 192` even when logging is disabled) directly into `console.log` (`journald`).
  1. **Privacy Leakage:** Any same-UID process can set `enable-logging = true` via `dconf`/`gsettings` (or a user may leave debug logging toggled on), causing incognito browser tab titles, password manager vault item names, email subjects, and secret URLs in titles to be written permanently to persistent `systemd-journald` logs on disk.
  2. **Log / Terminal Escape Injection:** `logger.js` ([src/utils/logger.js:31-60](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/logger.js#L31-L60)) does not strip `\r`, `\n`, or C0/C1/ANSI escape codes (`\x00-\x1f`, `\x7f-\x9f`), enabling malicious webpages (`<title>...\n[GnomeMagicLamp] ...</title>`) to forge log entries or inject escape sequences into terminals running `./tools/logs` (`journalctl /usr/bin/gnome-shell -f`).
- **Remediation:** Log non-sensitive window identifiers (`meta_window.get_wm_class?.()` or `meta_window.get_id?.()`) instead of raw window titles, only evaluate diagnostic strings when `this.ENABLE_LOGGING` is `true`, and sanitize control characters in `logger.js`:

```diff
--- a/src/utils/logger.js
+++ b/src/utils/logger.js
@@ -26,12 +26,17 @@
 const PREFIX = '[GnomeMagicLamp]';

+function sanitizeLogText(value) {
+  // Strip ASCII/C1 control characters (including CR, LF, NUL, ESC/ANSI CSI/OSC)
+  return String(value).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 256);
+}
+
 export const logger = {
   log: (isEnabled, message) => {
     if (!isEnabled) return;
-    console.log(`${PREFIX} ${message}`);
+    console.log(`${PREFIX} ${sanitizeLogText(message)}`);
   },
```

_(Apply `sanitizeLogText` identically to `debug`, `info`, `warn`, and `error` in [src/utils/logger.js:37-59](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/logger.js#L37-L59), and replace `actor.meta_window.get_title?.()` in [extension.js:192](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L192) with `const windowLabel = this.ENABLE_LOGGING ? (actor.meta_window.get_wm_class?.() || 'Window') : '';`.)_

---

#### MEDIUM

- **ID & Title:** `[MED-01] GObject-to-JS Closure Reference Cycle (actor -> effect -> getIcon -> actor/extension) and Unreleased Fields in destroy()`
- **Location:** [extension.js:152-158](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L152-L158), [src/abstract/common.js:93-98](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L93-L98), [src/abstract/common.js:357-409](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L357-L409)
- **Verbatim Evidence:**

```js
// src/abstract/common.js:93-98
this.settingsData = params.settingsData;
this.getIcon = params.getIcon;
this._onDestroy =
  typeof params.onDestroy === 'function' ? params.onDestroy : null;
const rawIcon = typeof this.getIcon === 'function' ? this.getIcon() : undefined;
```

- **Mechanism & Impact:** `params.getIcon` (`() => this._getIcon(actor)` at [extension.js:154](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L154)) is invoked synchronously once at line 98 during `_init`, yet stored permanently on `this.getIcon` (alongside `this.settingsData`, `this.monitor`, and `this.iconMonitor`), and **none of these fields are nulled in `destroy()`** ([src/abstract/common.js:357-409](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L357-L409)). Storing `this.getIcon` creates a GObject-to-JS closure cycle (`Meta.WindowActor` -> `Clutter.DeformEffect` -> `getIcon` closure -> `actor` + `GnomeMagicLampExtension` -> `Gio.Settings`), delaying GObject finalization behind GJS toggle-reference GC sweeps and retaining `Gio.Settings` if any external reference holds a destroyed effect.
- **Remediation:** Do not store `params.getIcon` on `this` (or pass the resolved `icon` rect directly), and null `this.settingsData`, `this.monitor`, and `this.iconMonitor` in `destroy()`:

```diff
--- a/src/abstract/common.js
+++ b/src/abstract/common.js
@@ -91,11 +91,10 @@ export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
     super._init();

     this.settingsData = params.settingsData;
-    this.getIcon = params.getIcon;
     this._onDestroy =
       typeof params.onDestroy === 'function' ? params.onDestroy : null;
     const rawIcon =
-      typeof this.getIcon === 'function' ? this.getIcon() : undefined;
+      typeof params.getIcon === 'function' ? params.getIcon() : params.icon;
```

```diff
@@ -406,5 +405,8 @@ export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
       }
       this.destroy_actor(actor);
     }
+    this.settingsData = null;
+    this.monitor = null;
+    this.iconMonitor = null;
   }
```

---

- **ID & Title:** `[MED-02] Multi-Extension Monkey-Patch Collision, Nullified Closure Target on Restore, and Per-Transition Error().stack Allocation`
- **Location:** [src/utils/shellCompat.js:52-69](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L52-L69), [src/utils/shellCompat.js:116-136](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L116-L136)
- **Verbatim Evidence:**

```js
// src/utils/shellCompat.js:57-68
      const wrappedShouldAnimateActor = (actor, types) => {
        const stack = new Error().stack;
        if (
          stack?.includes('_minimizeWindow') ||
          stack?.includes('_unminimizeWindow')
        ) {
          return false;
        }
        return wm.original_shouldAnimateActor?.call(wm, actor, types) ?? true;
      };
...
// src/utils/shellCompat.js:119-122
  if (typeof wm.original_shouldAnimateActor === 'function') {
    wm._shouldAnimateActor = wm.original_shouldAnimateActor;
    wm.original_shouldAnimateActor = null;
  }
```

- **Mechanism & Impact:**
  1. **Co-Installed Extension Collision & Broken Passthrough:** If another animation extension wraps `wm._shouldAnimateActor` _after_ Magic Lamp enables, Magic Lamp's `restoreWindowManagerHooks` unconditionally overwrites `wm._shouldAnimateActor` (clobbering the second extension); if the second extension later disables, it restores `wrappedShouldAnimateActor` _after_ `wm.original_shouldAnimateActor` was set to `null` (`line 121`), causing `wrappedShouldAnimateActor` to remain active while `wm.original_shouldAnimateActor?.call(...) ?? true` (`line 65`) forces `true` for all window animations!
  2. **Stack Stringification Overhead & False-Positive Substring Match:** `new Error().stack` walks and stringifies the full JS call stack on **every** window map, destroy, size-change, minimize, and unminimize event, and `stack?.includes('_minimizeWindow')` matches unanchored substrings anywhere in file paths or caller names.
- **Remediation:** Capture `origShouldAnimate` in a lexical closure alongside an `_active` boolean flag (so even retained wrappers become transparent pass-throughs after `restoreWindowManagerHooks`), only overwrite `wm._shouldAnimateActor` on restore if it is still `wrappedShouldAnimateActor`, and match function names at frame start (`/(?:^|\n)_u?n?minimizeWindow@/`) instead of unanchored file-path substrings:

```diff
--- a/src/utils/shellCompat.js
+++ b/src/utils/shellCompat.js
@@ -54,17 +54,20 @@ export function patchWindowManagerHooks(wm, isLoggingEnabled = false) {
   if (typeof wm._shouldAnimateActor === 'function') {
     if (!wm._shouldAnimateActor._isMagicLampWrapper) {
+      const origShouldAnimate = wm._shouldAnimateActor;
       if (!wm.original_shouldAnimateActor) {
-        wm.original_shouldAnimateActor = wm._shouldAnimateActor;
+        wm.original_shouldAnimateActor = origShouldAnimate;
       }
       const wrappedShouldAnimateActor = (actor, types) => {
-        const stack = new Error().stack;
-        if (
-          stack?.includes('_minimizeWindow') ||
-          stack?.includes('_unminimizeWindow')
-        ) {
-          return false;
+        if (wrappedShouldAnimateActor._active) {
+          const stack = new Error().stack;
+          if (stack && /(?:^|\n)_?u?n?minimizeWindow@/.test(stack)) {
+            return false;
+          }
         }
-        return wm.original_shouldAnimateActor?.call(wm, actor, types) ?? true;
+        return origShouldAnimate.call(wm, actor, types);
       };
       wrappedShouldAnimateActor._isMagicLampWrapper = true;
+      wrappedShouldAnimateActor._active = true;
       wm._shouldAnimateActor = wrappedShouldAnimateActor;
     }
```

```diff
@@ -117,8 +120,13 @@ export function restoreWindowManagerHooks(wm) {
   if (!wm) return;

   if (typeof wm.original_shouldAnimateActor === 'function') {
-    wm._shouldAnimateActor = wm.original_shouldAnimateActor;
+    if (wm._shouldAnimateActor?._isMagicLampWrapper) {
+      wm._shouldAnimateActor._active = false;
+      wm._shouldAnimateActor = wm.original_shouldAnimateActor;
+    }
     wm.original_shouldAnimateActor = null;
   }
```

---

- **ID & Title:** `[MED-03] Missing * this.k Factor in _deformLeft and _deformTop Causes Immediate Frame-0 / Final-Frame Vertex Jump, Plus Unchecked v.tx / v.ty Finity`
- **Location:** [src/abstract/common.js:450-466](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L450-L466), [src/abstract/common.js:475-477](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L475-L477), [src/abstract/common.js:504-506](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L504-L506)
- **Verbatim Evidence:**

```js
// src/abstract/common.js:474-477 (_deformLeft)
const x = (width - this.j * width) * v.tx;
const y =
  (v.ty * this.window.height * (x + (width - x) * (1 - this.k))) / width +
  (v.ty * this.icon.height * (width - x)) / width;

// src/abstract/common.js:503-506 (_deformTop)
const y = (height - this.j * height) * v.ty;
const x =
  (v.tx * this.window.width * (y + (height - y) * (1 - this.k))) / height +
  (v.tx * this.icon.width * (height - y)) / height;
```

- **Mechanism & Impact:**
  1. When `iconPosition` is `St.Side.LEFT`, `_determineIconSide` zeroes `this.icon.width` ([src/abstract/common.js:323](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L323)) while `this.icon.height` remains non-zero (e.g., `48px`). At `progress = 0` (`this.k = 0, this.j = 0`), `_deformLeft` evaluates `y = v.ty * this.window.height + v.ty * this.icon.height * (1 - v.tx)` instead of `v.ty * this.window.height`, stretching the left edge of the window downward by `+48px` on the very first frame of minimize (and snapping by `48px` on the final frame of unminimize). Identically, in `_deformTop`, `this.icon.width` remains non-zero (`48px`), stretching the top edge horizontally by `+48px` at `k = 0, j = 0`.
  2. `vfunc_deform_vertex` ([src/abstract/common.js:450-466](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L450-L466)) validates `Number.isFinite(w)` and `Number.isFinite(h)` but omits `Number.isFinite(v.tx)` and `Number.isFinite(v.ty)`, allowing `NaN` texture coordinates to write `NaN` into `v.x`/`v.y`.
- **Remediation:** Multiply the icon interpolation term by `this.k` in `_deformLeft` and `_deformTop`, and check `Number.isFinite(v.tx) && Number.isFinite(v.ty)` in `vfunc_deform_vertex`:

```diff
--- a/src/abstract/common.js
+++ b/src/abstract/common.js
@@ -453,6 +453,8 @@ export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
       !this._deformSide ||
       !v ||
+      !Number.isFinite(v.tx) ||
+      !Number.isFinite(v.ty) ||
       !Number.isFinite(w) ||
       !Number.isFinite(h) ||
       !Number.isFinite(this.window.width) ||
```

```diff
@@ -474,7 +476,7 @@ export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
     const x = (width - this.j * width) * v.tx;
     const y =
       (v.ty * this.window.height * (x + (width - x) * (1 - this.k))) / width +
-      (v.ty * this.icon.height * (width - x)) / width;
+      (v.ty * this.icon.height * (width - x) * this.k) / width;
```

```diff
@@ -503,7 +505,7 @@ export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
     const y = (height - this.j * height) * v.ty;
     const x =
       (v.tx * this.window.width * (y + (height - y) * (1 - this.k))) / height +
-      (v.tx * this.icon.width * (height - y)) / height;
+      (v.tx * this.icon.width * (height - y) * this.k) / height;
```

---

- **ID & Title:** `[MED-04] EGO Packaging & Metadata Blockers: Tracked/Bundled gschemas.compiled, Unverified Shell Version "51", and Inaccurate Xorg/Maximize Description`
- **Location:** [metadata.json:3-8](file:///home/kylebaker/dev/git/gnome-magic-lamp/metadata.json#L3-L8), [.gitignore:20](file:///home/kylebaker/dev/git/gnome-magic-lamp/.gitignore#L20), [tools/Makefile:30](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/Makefile#L30), [tools/Makefile:91-96](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/Makefile#L91-L96), [tools/Makefile:119-123](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/Makefile#L119-L123), [tools/smoke-test:73](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/smoke-test#L73)
- **Verbatim Evidence:**

```json
// metadata.json:3-8
  "description": "GNOME Magic Lamp is a window minimize and maximize animation effect for GNOME Shell which is inspired by Compiz.\n\nNB:\nIn case of update error please restart Gnome Shell (on Xorg press ALT+F2 then write r and press enter, on Wayland end the session and log in again)",
  "url": "https://github.com/kyleabaker/gnome-magic-lamp",
  "uuid": "gnome-magic-lamp@kyleabaker.github.com",
  "settings-schema": "org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp",
  "shell-version": ["49", "50", "51"],
  "version": 1
```

- **Mechanism & Impact:**
  1. **Compiled Binary Schema in Git & EGO Zip:** `schemas/gschemas.compiled` is listed in [.gitignore:20](file:///home/kylebaker/dev/git/gnome-magic-lamp/.gitignore#L20) yet tracked in Git (`git ls-files`) and copied into `dist/gnome-magic-lamp@kyleabaker.github.com.zip` ([tools/Makefile:30](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/Makefile#L30), enforced by [tools/smoke-test:73](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/smoke-test#L73)). On GNOME 45+, EGO review guidelines forbid shipping unnecessary compiled `gschemas.compiled` binaries in `.zip` submissions (`gnome-extensions pack` omits it and `gnome-extensions install` compiles `.gschema.xml` automatically).
  2. **`shell-version` `"51"`:** EGO rejects extensions claiming support for future GNOME Shell major versions not yet open for testing on EGO (`[UNVERIFIED API CHANGE — CONFIRM AGAINST TARGET SHELL VERSION]` for GNOME Shell 51 availability and private WM compatibility).
  3. **Misleading Description & Deprecated `version`:** [metadata.json:3](file:///home/kylebaker/dev/git/gnome-magic-lamp/metadata.json#L3) claims `"window minimize and maximize animation effect"` (the codebase implements `minimize` and `unminimize`, not `maximize`) and instructs Xorg `ALT+F2 -> r` on GNOME 49–51 (Wayland-only GNOME Shell releases). Also, integer `"version"` is overwritten by EGO (`"version-name"` is preferred for human-readable release tracking).
- **Remediation:** Run `git rm --cached schemas/gschemas.compiled`, exclude `gschemas.compiled` from the EGO `.zip` (or build with `gnome-extensions pack`), remove `'schemas/gschemas.compiled'` from `tools/smoke-test`, update `"description"` to `"minimize and unminimize"`, and confirm `"51"` is open on EGO before submission:

```diff
--- a/tools/Makefile
+++ b/tools/Makefile
@@ -118,7 +118,7 @@ build: test schemas
 # Create zip package
 zip: build
 	@$(call log_info,Creating zip package...)
-	(cd "$(DIST_DIR)" && $(ZIP) -r "$(ZIPNAME)" . -x "*.zip" >/dev/null)
+	(cd "$(DIST_DIR)" && $(ZIP) -r "$(ZIPNAME)" . -x "*.zip" "schemas/gschemas.compiled" >/dev/null)
 	@$(call log_info,Packaged as: $(ZIP_PATH))
 	@$(SMOKE_TEST) --check-bundle
```

```diff
--- a/tools/smoke-test
+++ b/tools/smoke-test
@@ -70,7 +70,6 @@ required = {
     'prefs.js',
     'metadata.json',
     'LICENSE',
-    'schemas/gschemas.compiled',
     'schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml',
```

---

- **ID & Title:** `[MED-05] GSettings Schema Omits <choices> and <range> Constraints and Stores Integer Tile Counts as Floating-Point Doubles`
- **Location:** [schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml:7-45](file:///home/kylebaker/dev/git/gnome-magic-lamp/schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml#L7-L45), [src/settings/data.js:54-58](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/settings/data.js#L54-L58)
- **Verbatim Evidence:**

```xml
    <key type="s" name="effect">
      <default>"default"</default>
      <summary>Effect</summary>
      <description>
        Deformation wave style for the Magic Lamp
        animation ("default" or "sine").
      </description>
    </key>

    <key type="d" name="duration">
      <default>400</default>
      <summary>Duration</summary>
      <description>Base animation duration in milliseconds.</description>
    </key>
```

- **Mechanism & Impact:** None of `effect` (`L7`), `duration` (`L16`), `x-tiles` (`L30`), or `y-tiles` (`L38`) declare GLib schema constraints (`<choices>` / `<range>`), allowing arbitrary strings (megabyte strings) or extreme/NaN/negative IEEE-754 doubles (`type="d"`) to be stored in `dconf` without `Gio.Settings` rejecting them at write time. Additionally, `x-tiles` and `y-tiles` represent discrete integer mesh subdivisions (`Clutter.DeformEffect.set_n_tiles(uint, uint)`) but use `type="d"` instead of `type="i"` (or `<range min="3.0" max="50.0"/>` if preserving schema backwards compatibility).
- **Remediation:** Add `<choices>` and `<range>` constraints to the schema XML (preserving `"d"` if backwards compatibility with existing `dconf` user databases is required, or migrating to `"i"` before v1 EGO publication):

```diff
--- a/schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml
+++ b/schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml
@@ -5,6 +5,10 @@
     path="/org/gnome/shell/extensions/com/github/kyleabaker/gnome-magic-lamp/"
   >
     <key type="s" name="effect">
+      <choices>
+        <choice value="default"/>
+        <choice value="sine"/>
+      </choices>
       <default>"default"</default>
       <summary>Effect</summary>
       <description>
@@ -14,6 +18,7 @@
     </key>

     <key type="d" name="duration">
+      <range min="100.0" max="1000.0"/>
       <default>400</default>
       <summary>Duration</summary>
       <description>Base animation duration in milliseconds.</description>
@@ -28,6 +33,7 @@
     </key>

     <key type="d" name="x-tiles">
+      <range min="3.0" max="50.0"/>
       <default>20.0</default>
       <summary>X Tiles</summary>
       <description>
@@ -36,6 +42,7 @@
     </key>

     <key type="d" name="y-tiles">
+      <range min="3.0" max="50.0"/>
       <default>20.0</default>
       <summary>Y Tiles</summary>
       <description>
```

---

- **ID & Title:** `[MED-06] prefs.js Retains GTK4 Widgets on ExtensionPreferences Instance, Uses Deprecated Gtk.ComboBoxText, Lacks External GSettings Sync, and Walks Private Window Content`
- **Location:** [prefs.js:62-111](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L62-L111), [prefs.js:132-150](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L132-L150), [prefs.js:181](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L181), [prefs.js:207-238](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L207-L238), [prefs.js:275-287](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L275-L287)
- **Verbatim Evidence:**

```js
// prefs.js:62-67
this.effectComboBox = this.addComboBox(
  group1,
  'Effect',
  settingsData.EFFECT,
  EFFECT_OPTIONS
);
// prefs.js:149-150
const header = this.findWidgetByType(window.get_content(), Adw.HeaderBar);
if (header) header.pack_start(button);
// prefs.js:208-212
const combo = new Gtk.ComboBoxText({
  hexpand: true,
  halign: Gtk.Align.END,
  valign: Gtk.Align.CENTER,
});
```

- **Mechanism & Impact:**
  1. **EGO Preferences Memory Leak Blocker:** Six GTK4 widgets are assigned to `this` (`this.effectComboBox` at `L62`, `this.durationSlider` at `L68`, `this.easeOutSwitch` at `L76`, `this.xTilesSlider` at `L86`, `this.yTilesSlider` at `L95`, `this.enableLoggingSwitch` at `L106`) on the `ExtensionPreferences` instance without cleanup on `window.connect('close-request', ...)`, keeping finalized GTK widget wrappers alive after the dialog closes.
  2. **Deprecated GTK 4.10+ API:** `Gtk.ComboBoxText` (`L208`) has been deprecated since GTK 4.10; Libadwaita provides `Adw.ComboRow` and `Adw.SwitchRow`.
  3. **Private Widget Tree Walk & Rigid Sizing:** `findWidgetByType(window.get_content(), Adw.HeaderBar)` (`L149`, `L275-287`) recursively spreads `[...parent]` across Libadwaita's private internal `Adw.PreferencesWindow` widget tree with no depth cap, and `scale.set_size_request(400, 15)` (`L181`) breaks responsive/narrow layouts.
  4. **Missing Two-Way Sync:** External `gsettings`/`dconf` edits while Preferences is open are not reflected in the widgets (`settings.connect('changed', ...)` is absent).
- **Remediation:** Keep widget references scoped locally inside `fillPreferencesWindow` (never on `this`), place the Reset button in a standard `Adw.PreferencesGroup` `Adw.ActionRow` instead of walking `window.get_content()`, remove `set_size_request(400, 15)` (or reduce to `200, -1`), and replace `Gtk.ComboBoxText` with `Adw.ComboRow` (`Gtk.StringList`):

```diff
--- a/prefs.js
+++ b/prefs.js
@@ -60,21 +60,21 @@ export default class Prefs extends ExtensionPreferences {
     // Group 1: Animation type and duration
     const group1 = Adw.PreferencesGroup.new();
     group1.set_title('Animation');
-    this.effectComboBox = this.addComboBox(
+    const effectComboBox = this.addComboBox(
       group1,
       'Effect',
       settingsData.EFFECT,
       EFFECT_OPTIONS
     );
-    this.durationSlider = this.addSlider(
+    const durationSlider = this.addSlider(
       group1,
       'Duration (ms)',
       settingsData.DURATION,
       SETTING_RANGES.DURATION.min,
       SETTING_RANGES.DURATION.max,
       0
     );
-    this.easeOutSwitch = this.addBooleanSwitch(
+    const easeOutSwitch = this.addBooleanSwitch(
       group1,
       'Ease Out',
       settingsData.EASE_OUT
@@ -84,16 +84,16 @@ export default class Prefs extends ExtensionPreferences {
     // Group 2: Tile grid
     const group2 = Adw.PreferencesGroup.new();
     group2.set_title('Tile Resolution');
-    this.xTilesSlider = this.addSlider(
+    const xTilesSlider = this.addSlider(
       group2,
       'X Tiles',
       settingsData.X_TILES,
       SETTING_RANGES.X_TILES.min,
       SETTING_RANGES.X_TILES.max,
       0
     );
-    this.yTilesSlider = this.addSlider(
+    const yTilesSlider = this.addSlider(
       group2,
       'Y Tiles',
       settingsData.Y_TILES,
@@ -104,15 +104,22 @@ export default class Prefs extends ExtensionPreferences {
     // Settings group 3: Enable Logging
     const group3 = Adw.PreferencesGroup.new();
-    this.enableLoggingSwitch = this.addBooleanSwitch(
+    const enableLoggingSwitch = this.addBooleanSwitch(
       group3,
       'Enable Logging',
       settingsData.ENABLE_LOGGING
     );
     page.add(group3);

     // Reset button
-    this.addResetButton(window, settingsData);
+    this.addResetButton(window, settingsData, {
+      effectComboBox,
+      durationSlider,
+      easeOutSwitch,
+      xTilesSlider,
+      yTilesSlider,
+      enableLoggingSwitch,
+    });

     window.add(page);
   }
```

_(Update `addResetButton(window, settingsData, controls)` at [prefs.js:125-147](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L125-L147) to reference `controls.*` instead of `this.*`.)_

---

- **ID & Title:** `[MED-07] Unpinned Mutable GitHub Action Tags Under contents: write, Missing Permissions Block in ci.yaml, and Unescaped GITHUB_OUTPUT Writes`
- **Location:** [.github/workflows/release.yaml:8-9](file:///home/kylebaker/dev/git/gnome-magic-lamp/.github/workflows/release.yaml#L8-L9), [.github/workflows/release.yaml:16](file:///home/kylebaker/dev/git/gnome-magic-lamp/.github/workflows/release.yaml#L16), [.github/workflows/release.yaml:19](file:///home/kylebaker/dev/git/gnome-magic-lamp/.github/workflows/release.yaml#L19), [.github/workflows/release.yaml:49-56](file:///home/kylebaker/dev/git/gnome-magic-lamp/.github/workflows/release.yaml#L49-L56), [.github/workflows/ci.yaml:9-20](file:///home/kylebaker/dev/git/gnome-magic-lamp/.github/workflows/ci.yaml#L9-L20), [.github/workflows/ci.yaml:45](file:///home/kylebaker/dev/git/gnome-magic-lamp/.github/workflows/ci.yaml#L45)
- **Verbatim Evidence:**

```yaml
# .github/workflows/release.yaml:47-58
- name: Get UUID and Version
  id: meta
  run: |
    UUID=$(jq -r .uuid metadata.json)
    VERSION=$(jq -r .version metadata.json)
    echo "uuid=$UUID" >> $GITHUB_OUTPUT
    echo "version=$VERSION" >> $GITHUB_OUTPUT

- name: Create GitHub Release
  id: create_release
  uses: softprops/action-gh-release@v3
```

- **Mechanism & Impact:**
  1. `release.yaml` grants `permissions: contents: write` (`L8-9`) while referencing mutable tags `actions/checkout@v7` (`L16`), `actions/setup-node@v7` (`L19`), and third-party `softprops/action-gh-release@v3` (`L56`) instead of immutable 40-char commit SHAs (and `ci.yaml` omits `permissions: contents: read` altogether while using mutable `@v7` tags at `L14`, `L17`, `L45`). A tag hijack on `softprops/action-gh-release@v3` can silently replace the published GNOME Shell extension `.zip` asset.
  2. `echo "uuid=$UUID" >> $GITHUB_OUTPUT` (`L51-52`) neither validates `$UUID`/`$VERSION` format nor quotes `$GITHUB_OUTPUT`, allowing newline injection if `metadata.json` is malformed.
- **Remediation:** Add top-level `permissions: contents: read` to `ci.yaml`, pin all GitHub Actions (or use built-in `gh release create` CLI with `GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` to eliminate the third-party `softprops/action-gh-release` dependency entirely!), and validate `UUID`/`VERSION` with strict regexes before writing to `"$GITHUB_OUTPUT"`:

```diff
--- a/.github/workflows/ci.yaml
+++ b/.github/workflows/ci.yaml
@@ -6,6 +6,9 @@ on:
   pull_request:
     branches: [main]

+permissions:
+  contents: read
+
 jobs:
```

```diff
--- a/.github/workflows/release.yaml
+++ b/.github/workflows/release.yaml
@@ -46,19 +46,19 @@ jobs:
       - name: Get UUID and Version
         id: meta
         run: |
-          UUID=$(jq -r .uuid metadata.json)
-          VERSION=$(jq -r .version metadata.json)
-          echo "uuid=$UUID" >> $GITHUB_OUTPUT
-          echo "version=$VERSION" >> $GITHUB_OUTPUT
+          UUID=$(jq -er '.uuid' metadata.json)
+          VERSION=$(jq -er '.version' metadata.json)
+          [[ "$UUID" =~ ^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$ ]]
+          [[ "$VERSION" =~ ^[0-9]+$ ]]
+          printf 'uuid=%s\nversion=%s\n' "$UUID" "$VERSION" >> "$GITHUB_OUTPUT"

       - name: Create GitHub Release
-        id: create_release
-        uses: softprops/action-gh-release@v3
-        with:
-          files: dist/${{ steps.meta.outputs.uuid }}.zip
-          name: Release ${{ github.ref_name }} (v${{ steps.meta.outputs.version }})
-          body: |
-            Automated build for version ${{ steps.meta.outputs.version }}.
-
-            Install via:
-            `gnome-extensions install ${{ steps.meta.outputs.uuid }}.zip`
-          draft: false
-          prerelease: false
+        env:
+          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
+          UUID: ${{ steps.meta.outputs.uuid }}
+          VERSION: ${{ steps.meta.outputs.version }}
+          TAG: ${{ github.ref_name }}
+        run: |
+          gh release create "$TAG" "dist/${UUID}.zip" \
+            --title "Release ${TAG} (v${VERSION})" \
+            --notes "Automated build for version ${VERSION}. Install via: \`gnome-extensions install --force ${UUID}.zip\`"
```

---

- **ID & Title:** `[MED-08] Unvalidated metadata.json .uuid Allows Path Traversal in Developer Symlink Script and Unsafe curl One-Liner in README.md`
- **Location:** [tools/setup-dev-symlink:4-8](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/setup-dev-symlink#L4-L8), [tools/Makefile:53-55](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/Makefile#L53-L55), [README.md:16-22](file:///home/kylebaker/dev/git/gnome-magic-lamp/README.md#L16-L22)
- **Verbatim Evidence:**

```bash
# tools/setup-dev-symlink:4-8
UUID=$(jq -er '.uuid' metadata.json 2>/dev/null || echo 'gnome-magic-lamp@kyleabaker.github.com')

# Create extensions folder if it doesn't exist and create symlink to root folder
mkdir -p ~/.local/share/gnome-shell/extensions
ln -sfn "$PWD" ~/.local/share/gnome-shell/extensions/"$UUID"

# README.md:17-21
curl -s https://api.github.com/repos/kyleabaker/gnome-magic-lamp/releases/latest \
| jq -r '.assets[] | select(.name | endswith(".zip")) | .browser_download_url' \
| xargs curl -L -o extension.zip \
&& gnome-extensions install --force extension.zip \
&& rm extension.zip
```

- **Mechanism & Impact:**
  1. In `tools/setup-dev-symlink:8`, `$UUID` is not checked against `/` or `..`; if run on an untrusted PR checkout whose `metadata.json` sets `"uuid": "../../../.config/autostart"`, `ln -sfn` overwrites symlinks outside `~/.local/share/gnome-shell/extensions/`. Also, symlinking `$PWD` exposes `node_modules/`, `tests/`, `.git/`, and `tools/` directly inside GNOME Shell's extensions directory. In `tools/Makefile:53`, `UUID := $(shell $(JQ) -r .uuid $(METADATA))` runs eagerly before target `check` verifies `jq` is installed.
  2. In `README.md:17-21`, `curl` omits `--fail` (`-f`) and `--proto '=https' --tlsv1.2`, writes to `./extension.zip` in the caller's working directory (clobbering existing files or following symlinks in shared directories like `/tmp`), and handles multiple `.zip` assets unsafely via `xargs curl -L -o extension.zip`.
- **Remediation:** Validate `UUID` against `^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$` in `tools/setup-dev-symlink` (and symlink `dist/` after `make -f tools/Makefile build` instead of repo root `$PWD`), and harden the `README.md` install snippet with `mktemp -d`, `curl -fsSL --proto '=https' --tlsv1.2`, and `first(...)` in `jq`:

```diff
--- a/tools/setup-dev-symlink
+++ b/tools/setup-dev-symlink
@@ -2,7 +2,10 @@
 set -euo pipefail

 UUID=$(jq -er '.uuid' metadata.json 2>/dev/null || echo 'gnome-magic-lamp@kyleabaker.github.com')
+if [[ ! "$UUID" =~ ^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$ ]]; then
+  echo "Invalid UUID in metadata.json: $UUID" >&2
+  exit 1
+fi

-# Create extensions folder if it doesn't exist and create symlink to root folder
 mkdir -p ~/.local/share/gnome-shell/extensions
 ln -sfn "$PWD" ~/.local/share/gnome-shell/extensions/"$UUID"
```

---

#### LOW

- **ID & Title:** `[LOW-01] Hidden Overview Dash Prioritized Ahead of meta_window.get_icon_geometry(), Valid (0, 0) Icon Coordinates Rejected, and Negative PID (-1) Treated as Truthy`
- **Location:** [extension.js:194-220](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L194-L220), [src/utils/shellCompat.js:214-245](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L214-L245)
- **Verbatim Evidence:**

```js
// src/utils/shellCompat.js:214-215, 226-242
  const pid = metaWindow.get_pid?.();
  if (!windowAppId && !pid) return null;
...
    if (
      (windowAppId && appId === windowAppId) ||
      (pid && app?.get_pids?.()?.includes?.(pid))
    ) {
...
        if (
          Number.isFinite(x) &&
          Number.isFinite(y) &&
          (x !== 0 || y !== 0) &&
          width > 0 &&
          height > 0
        ) {
          return { x, y, width, height };
        }
```

- **Mechanism & Impact:**
  1. `_getIcon` ([extension.js:195-220](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L195-L220)) queries `Main.overview.dash` _before_ `actor.meta_window.get_icon_geometry()`. Once the Overview has been opened once in a session, `Main.overview.dash` children retain non-zero cached allocations even while hidden; on multi-monitor Dash-to-Dock, Dash-to-Panel, or GNOME Classic Window List setups that explicitly publish per-monitor taskbar rects via `meta_window.set_icon_geometry()`, `_findDashIconForActor` overrides the window's true taskbar icon with the hidden primary Overview Dash position.
  2. `(x !== 0 || y !== 0)` (`line 239`) falsely rejects a valid mapped top-left `(0, 0)` dock icon when `dashElement.has_allocation?.()` is available.
  3. `metaWindow.get_pid()` returns `-1` in Mutter when PID is unknown; `-1` is truthy in JS (`Boolean(-1) === true`), bypassing `!pid` at `line 215` and `line 228`.
- **Remediation:** Prefer `actor.meta_window.get_icon_geometry()` first (falling back to `_findDashIconForActor` when `hasIcon` is false), require `const validPid = Number.isInteger(pid) && pid > 0 ? pid : 0;`, and check `dashElement.has_allocation?.() !== false` when `x === 0 && y === 0`:

```diff
--- a/src/utils/shellCompat.js
+++ b/src/utils/shellCompat.js
@@ -211,8 +211,9 @@ export function findDashIconForWindow(

   const windowApp = windowTracker?.get_window_app?.(metaWindow);
   const windowAppId = windowApp?.get_id?.();
-  const pid = metaWindow.get_pid?.();
+  const rawPid = metaWindow.get_pid?.();
+  const pid = Number.isInteger(rawPid) && rawPid > 0 ? rawPid : 0;
   if (!windowAppId && !pid) return null;
```

---

- **ID & Title:** `[LOW-02] sanitizeNumber Coerces Boolean true to 1 Instead of Fallback, and actor.get_size() Non-Iterable Return Can Throw on Array Destructuring`
- **Location:** [src/abstract/common.js:51-56](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L51-L56), [src/abstract/common.js:189](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L189)
- **Verbatim Evidence:**

```js
// src/abstract/common.js:51-56
function sanitizeNumber(value, min, max, fallback, round = false) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  const clamped = Math.max(min, Math.min(max, num));
  return round ? Math.round(clamped) : clamped;
}

// src/abstract/common.js:189
const [rawW, rawH] = actor.get_size?.() ?? [0, 0];
```

- **Mechanism & Impact:** `Number(true)` evaluates to `1`, so `sanitizeNumber(true, 3, 50, 20, true)` clamps to `3` instead of returning `fallback` (`20`). At `line 189`, if a mocked or drifted `actor.get_size()` returns a non-iterable truthy object, array destructuring throws `TypeError`.
- **Remediation:** Reject booleans/symbols before `Number(value)` (`if (typeof value === 'boolean' || typeof value === 'symbol') return fallback;`) and guard `const size = actor.get_size?.(); const [rawW, rawH] = Array.isArray(size) ? size : [0, 0];`.

---

- **ID & Title:** `[LOW-03] SPDX License Mismatch (GPL-3.0-only vs GPL-3.0-or-later), Dev Tool in Runtime dependencies, .gitignore Typo, and Mutating Legacy Build Script`
- **Location:** [package.json:20](file:///home/kylebaker/dev/git/gnome-magic-lamp/package.json#L20), [package.json:33-35](file:///home/kylebaker/dev/git/gnome-magic-lamp/package.json#L33-L35), [.gitignore:3](file:///home/kylebaker/dev/git/gnome-magic-lamp/.gitignore#L3), [tools/build-deprecated:22-23](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/build-deprecated#L22-L23), [tools/build-deprecated:40](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/build-deprecated#L40), [tools/build-deprecated:70](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/build-deprecated#L70)
- **Verbatim Evidence:**

```json
// package.json:20, 33-35
  "license": "GPL-3.0-only",
...
  "dependencies": {
    "npm-check-updates": "^23.1.1"
  }
```

```gitignore
# .gitignore:3
.package-lock.json
```

- **Mechanism & Impact:**
  1. [package.json:20](file:///home/kylebaker/dev/git/gnome-magic-lamp/package.json#L20) declares `"GPL-3.0-only"`, contradicting `GPL-3.0-or-later` (`"either version 3 of the License, or (at your option) any later version"`) in all source headers ([extension.js:14-15](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L14-L15)) and [README.md:114](file:///home/kylebaker/dev/git/gnome-magic-lamp/README.md#L114).
  2. `npm-check-updates` is listed under `"dependencies"` instead of `"devDependencies"`.
  3. [.gitignore:3](file:///home/kylebaker/dev/git/gnome-magic-lamp/.gitignore#L3) lists `.package-lock.json` (leading dot typo; `package-lock.json` is intentionally tracked for `npm ci`, so the stale entry should be removed or clarified).
  4. [tools/build-deprecated](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/build-deprecated) mutates source files (`npm run format` at `L23`), omits `--strict` (`L40`), omits `-x "*.zip"` (`L70`), and skips `smoke-test`.
- **Remediation:** Change `"license"` in `package.json` to `"GPL-3.0-or-later"`, move `"npm-check-updates"` into `"devDependencies"`, remove `.package-lock.json` from `.gitignore`, and delete `tools/build-deprecated`.

---

- **ID & Title:** `[LOW-04] Redundant 'use strict' Directives Across All 14 ES Modules and Unprefixed GObject.registerClass Calls`
- **Location:** [extension.js:26](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L26), [prefs.js:26](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L26), [src/abstract/common.js:26](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L26), [src/abstract/common.js:86-88](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L86-L88), [src/effects/minimize.js:26](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/effects/minimize.js#L26), [src/effects/minimize.js:41-43](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/effects/minimize.js#L41-L43), [src/effects/unminimize.js:26](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/effects/unminimize.js#L26), [src/effects/unminimize.js:41-43](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/effects/unminimize.js#L41-L43), [src/settings/data.js:26](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/settings/data.js#L26), [src/utils/common.js:24](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/common.js#L24), [src/utils/logger.js:24](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/logger.js#L24), [src/utils/shellCompat.js:24](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L24), [tests/helpers/gjs-env.js:12](file:///home/kylebaker/dev/git/gnome-magic-lamp/tests/helpers/gjs-env.js#L12), [tests/effects.test.js:12](file:///home/kylebaker/dev/git/gnome-magic-lamp/tests/effects.test.js#L12), [tests/extension-prefs.test.js:12](file:///home/kylebaker/dev/git/gnome-magic-lamp/tests/extension-prefs.test.js#L12), [tests/shell-compat.test.js:12](file:///home/kylebaker/dev/git/gnome-magic-lamp/tests/shell-compat.test.js#L12), [tests/utils.test.js:12](file:///home/kylebaker/dev/git/gnome-magic-lamp/tests/utils.test.js#L12)
- **Verbatim Evidence:**

```js
// src/abstract/common.js:26, 85-88
'use strict';
...
export class AbstractCommonMagicLampEffect extends Clutter.DeformEffect {
  static {
    GObject.registerClass(this);
  }
```

- **Mechanism & Impact:** ECMAScript modules (`"type": "module"`) are unconditionally in strict mode, making `'use strict';` redundant across all 14 `.js` files (flagged in EGO style reviews). Furthermore, the three `GObject.registerClass(this)` calls omit explicit `GTypeName` metadata (`GnomeMagicLamp_AbstractEffect`, `GnomeMagicLamp_MinimizeEffect`, `GnomeMagicLamp_UnminimizeEffect`); explicit extension-namespaced `GTypeName`s prevent GType name ambiguity in debugging/inspector tools and guard against collisions with legacy forks (`compiz-alike-magic-lamp-effect`).
- **Remediation:** Remove `'use strict';` from all 14 ES module files and pass `{ GTypeName: 'GnomeMagicLamp_...' }` to `GObject.registerClass`.

---

### 5. GNOME Shell Best Practices & EGO Compliance

1. **Lifecycle & Resource Cleanup (`enable()` / `disable()`):**
   - **Signals:** `global.window_manager` `'minimize'`/`'unminimize'` ([extension.js:106-127](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L106-L127)), `Clutter.Timeline` `'new-frame'`/`'completed'` ([src/abstract/common.js:220-227](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L220-L227)), and `Main.layoutManager` `'monitors-changed'` ([src/abstract/common.js:231-233](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L231-L233)) are disconnected on normal teardown. **Gaps:** Missing `try/finally` around `disable()` cleanup (`[HIGH-01]`), missing `'kill-window-effects'` and `actor.connect('destroy', ...)` (`[HIGH-04]`), un-nulled `settingsData`/`getIcon` on effects (`[MED-01]`), and GTK4 widget retention on `this` in `prefs.js` (`[MED-06]`). Using GNOME Shell's `connectObject()` / `disconnectObject(this)` idiom would eliminate manual signal ID bookkeeping (`_minimizeId`, `_unminimizeId`, `_monitorsChangedId`).
   - **Timers / Cancellables / FileMonitors / D-Bus / Keybindings:** Zero `GLib.timeout_add`/`idle_add` (uses frame-clock-driven `Clutter.Timeline`, which is good practice and avoids EGO's `GLib.Source` leak pitfalls), zero `Gio.FileMonitor`, zero D-Bus exports, zero keybindings.
   - **Monkey-Patched Methods:** `Main.wm._shouldAnimateActor`, `Main.wm._shellwm.completed_minimize`, and `completed_unminimize` are restored in `restoreWindowManagerHooks`, subject to `[HIGH-01]`, `[HIGH-05]`, and `[MED-02]`.
2. **Process Isolation (`extension.js` vs `prefs.js`):**
   - **PASS.** `extension.js` and `src/effects/*`, `src/abstract/*`, `src/utils/shellCompat.js` import only `gi://Shell`, `gi://GObject`, `gi://Clutter`, `gi://St`, and `resource:///org/gnome/shell/...`. `prefs.js` imports only `gi://Adw`, `gi://Gtk`, `resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js`, and the pure-JS shared module `./src/settings/data.js` (which has zero GI imports). Zero forbidden GTK-in-Shell or Clutter/Meta-in-Prefs cross-imports exist.
3. **Main Thread Health:**
   - Zero synchronous disk/network I/O (`load_contents`, `Soup`) or synchronous D-Bus calls exist.
   - **Frame-Clock Hazards Flagged:** Synchronous `Main.overview.dash._redisplay()` on every minimize/unminimize (`[HIGH-02]`), unbounded concurrent `100x100` CPU `vfunc_deform_vertex` loops (`[HIGH-02]`), and `new Error().stack` allocation inside `_shouldAnimateActor` (`[MED-02]`).
4. **ESM & Modern GJS Idioms:**
   - Correctly subclasses `Extension` (`extension.js:53`) and `ExtensionPreferences` (`prefs.js:43`) using GNOME 45+ ES module syntax and `this.getSettings()`.
   - **Gaps:** Bundled/tracked `schemas/gschemas.compiled` (`[MED-04]`), deprecated `Gtk.ComboBoxText` (`[MED-06]`), redundant `'use strict'` (`[LOW-04]`), and missing gettext translation calls (`_()` is configured as a global in [eslint.config.js:16](file:///home/kylebaker/dev/git/gnome-magic-lamp/eslint.config.js#L16) but never used in `prefs.js` or `metadata.json` `gettext-domain`).

---

### 6. DRY Methodology, Maintainability & Architecture

Every confirmed duplicated block in the repository is enumerated below:

1. **Axis-Transposed Mesh Deformation Formulas (148 lines):**
   - `_deformLeft` ([src/abstract/common.js:468-495](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L468-L495)) and `_deformTop` ([src/abstract/common.js:497-524](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L497-L524)) duplicate identical math with `x`/`width` and `y`/`height` swapped — directly causing `[MED-03]` to appear in both functions.
   - `_deformRight` ([src/abstract/common.js:526-572](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L526-L572)) and `_deformBottom` ([src/abstract/common.js:574-617](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L574-L617)) likewise duplicate identical far-edge math with axes swapped.
   - _Idiomatic Abstraction:_ Extract two pure helpers `_deformNearEdge(primaryTex, secondaryTex, winPrimary, winSecondary, iconSecondary, iconPosSecondary, winPosSecondary, relPrimary)` and `_deformFarEdge(...)`, calling each from thin 3-line `_deformLeft`/`_deformTop` and `_deformRight`/`_deformBottom` adapters (making the pure math directly unit-testable without `Clutter.DeformEffect` mocks).
2. **Duplicated Monitor & Fallback Icon Resolution:**
   - [extension.js:223-246](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L223-L246) and [src/abstract/common.js:181-186](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L181-L186) + [src/abstract/common.js:240-243](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L240-L243) duplicate monitor index lookup (`monitors?.[monitorIndex] || primaryMonitor || monitors?.[0]`) and bottom-center coordinate calculation (`x: monitor.x + monitor.width / 2, y: monitor.y + monitor.height`).
   - _Idiomatic Abstraction:_ Add `resolveMonitorForWindow(layoutManager, metaWindow)` in `src/utils/shellCompat.js`.
3. **Symmetric `completed_minimize` / `completed_unminimize` Hook Wrappers:**
   - Patching ([src/utils/shellCompat.js:86-96](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L86-L96) and [src/utils/shellCompat.js:98-108](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L98-L108)), restoring ([src/utils/shellCompat.js:127-130](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L127-L130) and [src/utils/shellCompat.js:132-135](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L132-L135)), and completing ([src/utils/shellCompat.js:145-154](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L145-L154) and [src/utils/shellCompat.js:163-172](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/shellCompat.js#L163-L172)) repeat identical logic for `'completed_minimize'` and `'completed_unminimize'`.
   - _Idiomatic Abstraction:_ Iterate over `const COMPLETION_METHODS = ['completed_minimize', 'completed_unminimize']` and parameterize `completeWindowManagerTransition(wm, methodName, actor)`.
4. **Progress Clamping & Split Normalization:**
   - [src/effects/minimize.js:73-77](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/effects/minimize.js#L73-L77) and [src/effects/unminimize.js:82-86](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/effects/unminimize.js#L82-L86) duplicate `p` clamping and `split` validation (`0.3` magic number also hardcoded at [src/abstract/common.js:115](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L115)).
   - _Idiomatic Abstraction:_ Normalize `p` and `split` once inside `AbstractCommonMagicLampEffect.on_tick_elapsed` before calling `this.update_progress(p, split)`.
5. **`prefs.js` Row Construction & Reset Enumeration:**
   - `Adw.ActionRow` boilerplate is repeated at [prefs.js:190-195](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L190-L195), [prefs.js:231-236](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L231-L236), and [prefs.js:260-265](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L260-L265), and all 6 settings are manually reset and re-pushed at [prefs.js:133-146](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L133-L146).
   - _Idiomatic Abstraction:_ Use `Adw.ComboRow`, `Adw.SpinRow` (or a single `_appendActionRow(group, title, widget)` helper), and loop over `settings.settings_schema.list_keys()` calling `settings.reset(key)` with `Gio.Settings.bind` / `settings.connect('changed', ...)` updating UI widgets automatically.
6. **Triplicated Setting Ranges & Magic Constants:**
   - Bounds/defaults are split across [schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml:7-50](file:///home/kylebaker/dev/git/gnome-magic-lamp/schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml#L7-L50), [src/settings/data.js:28-43](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/settings/data.js#L28-L43), and diverging magic literals in [src/abstract/common.js:115](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L115), [src/abstract/common.js:126](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L126) (`EPSILON = 40`), [src/abstract/common.js:135-136](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L135-L136) (`10, 10000`), [src/abstract/common.js:145](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L145) (`100`), [src/abstract/common.js:152](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L152) (`100`), and [src/abstract/common.js:213](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L213) (`0.75, 1.5`).
7. **Logger Wrapper Duplication:**
   - [src/utils/logger.js:32-50](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/utils/logger.js#L32-L50) repeats identical 3-line bodies for `log`, `debug`, `info`, and `warn`.
8. **CI Workflow & Build Script Duplication:**
   - [.github/workflows/ci.yaml:13-43](file:///home/kylebaker/dev/git/gnome-magic-lamp/.github/workflows/ci.yaml#L13-L43) and [.github/workflows/release.yaml:15-45](file:///home/kylebaker/dev/git/gnome-magic-lamp/.github/workflows/release.yaml#L15-L45) duplicate 31 lines of identical steps; [tools/build-deprecated:1-83](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/build-deprecated#L1-L83) duplicates [tools/Makefile:1-132](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/Makefile#L1-L132); [tools/logs:4](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/logs#L4) and [tools/setup-dev-symlink:4](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/setup-dev-symlink#L4) duplicate `UUID` extraction.

---

### 7. Documentation & Maintainability Audit

#### `metadata.json` & GSettings Schema Gaps

- **[metadata.json:3](file:///home/kylebaker/dev/git/gnome-magic-lamp/metadata.json#L3) & [package.json:4](file:///home/kylebaker/dev/git/gnome-magic-lamp/package.json#L4) & [README.md:8](file:///home/kylebaker/dev/git/gnome-magic-lamp/README.md#L8):** All three state `"minimize and maximize animation effect"` — `maximize` is not implemented (`minimize` and `unminimize` are).
- **[metadata.json:3](file:///home/kylebaker/dev/git/gnome-magic-lamp/metadata.json#L3), [README.md:24](file:///home/kylebaker/dev/git/gnome-magic-lamp/README.md#L24), [README.md:64](file:///home/kylebaker/dev/git/gnome-magic-lamp/README.md#L64), [README.md:110](file:///home/kylebaker/dev/git/gnome-magic-lamp/README.md#L110), [tools/Makefile:132](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/Makefile#L132):** Reference legacy Xorg `Alt+F2 -> r` despite `metadata.json` targeting GNOME 49–51 only.
- **[tools/Makefile:1](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/Makefile#L1):** Stale header comment `# Makefile for GNOME gnome-magic-lamp Windows Extension`.
- **[schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml:16-45](file:///home/kylebaker/dev/git/gnome-magic-lamp/schemas/org.gnome.shell.extensions.com.github.kyleabaker.gnome-magic-lamp.gschema.xml#L16-L45):** Descriptions omit allowed min/max bounds (`100–1000 ms`, `3–50 tiles`), and `enable-logging` (`L46-50`) does not warn users that diagnostic output is written to the system journal.

#### Code Documentation (JSDoc & Stale Inline Comments)

- **Inaccurate Log Message / Comment Contradictions:**
  - [src/abstract/common.js:235](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L235) logs `'Extension initialized.'` on _every window minimize/unminimize animation_ (it is effect initialization, not extension initialization).
  - [src/abstract/common.js:198](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L198) states `// Re-parent to Main.uiGroup to escape monitor clipping bounds`, whereas `global.window_group` is not monitor-clipped; reparenting actually changes Z-order relative to panels/docks and workspaces.
  - [prefs.js:47](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L47) types `@param {Gtk.Window} window` instead of `@param {Adw.PreferencesWindow} window`, and `@param {Object} settingsData` at [prefs.js:160](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L160), [prefs.js:204](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L204), and [prefs.js:245](file:///home/kylebaker/dev/git/gnome-magic-lamp/prefs.js#L245) refers to a single `{ get, set }` accessor rather than the full `settingsData` map.
- **Undocumented Core Methods:** None of the lifecycle or window-transition methods in [extension.js:53-269](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L53-L269) (`enable`, `disable`, `_handleWindowTransition`, `_getIcon`, `_removeEffects`) or deformation methods in [src/abstract/common.js:90-410](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L90-L410) and [src/abstract/common.js:450-617](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L450-L617) (`_init`, `vfunc_set_actor`, `_initializeIconPosition`, `_determineIconSide`, `destroy`, `vfunc_deform_vertex`, `_deformLeft`/`Top`/`Right`/`Bottom`) have JSDoc parameter/invariant contracts.

#### Project Documentation (`README.md` & Security/Architecture Docs)

- `README.md` lacks:
  1. **Private GNOME Shell API Notice:** Explicit documentation of the four private GNOME Shell symbols relied upon (`Main.wm._shouldAnimateActor`, `Main.wm._shellwm.completed_minimize`, `Main.wm._shellwm.completed_unminimize`, `Main.overview.dash._box` / `_redisplay`) so maintainers know what to verify on each new GNOME Shell beta.
  2. **External Tool Dependencies for `smoke-test`:** `python3` and `gjs` are used by [tools/smoke-test:20-108](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/smoke-test#L20-L108) (`npm run test:smoke`) and `node >= 22.15` (`module.registerHooks` in [tests/helpers/gjs-env.js:14](file:///home/kylebaker/dev/git/gnome-magic-lamp/tests/helpers/gjs-env.js#L14)) is required by `npm test`, but neither `python3`, `gjs`, nor the Node version requirement (`>= 22.15`) is listed in [README.md:35-40](file:///home/kylebaker/dev/git/gnome-magic-lamp/README.md#L35-L40) or `"engines"` in [package.json](file:///home/kylebaker/dev/git/gnome-magic-lamp/package.json).

#### Ready-to-Paste JSDoc Snippets for Priority Undocumented Components

```js
/**
 * Attaches a Magic Lamp Clutter.DeformEffect to `actor` for a minimize or unminimize
 * transition, or delegates immediately to Mutter's stock completion callback when
 * animations are suppressed (Overview visible, active modal grab, inactive workspace,
 * accessibility `enable-animations` disabled, or concurrent effect cap reached).
 *
 * Invariant: `completeFallback(Main.wm, actor)` (or the effect's `destroy_actor` hook)
 * MUST be invoked exactly once per `Shell.WM` signal emission to balance Mutter's
 * internal `minimize_in_progress` / `unminimize_in_progress` reference count.
 *
 * @param {Meta.WindowActor} actor - Compositor window actor undergoing transition.
 * @param {object} options - Transition configuration.
 * @param {string} options.effectName - Unique Clutter effect slot name on `actor`.
 * @param {typeof AbstractCommonMagicLampEffect} options.EffectClass - Concrete effect subclass.
 * @param {(wm: object, actor: Meta.WindowActor) => void} options.completeFallback - Direct Shell.WM completion callback.
 * @param {boolean} options.skipMetaUnminimize - Suppresses `meta_window.unminimize()` when canceling an in-flight unminimize.
 * @param {boolean} options.showBeforeEffect - Whether to ensure `actor.show()` before starting deformation.
 */
```

```js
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
```

---

### 8. Prioritized Remediation Roadmap

1. **Immediate Blockers (Fix Before Release / EGO Submission)**
   - **Fix `disable()` atomicity (`[HIGH-01]`):** Wrap actor/effect cleanup in `try/catch` + `try/finally` in [extension.js:68-87](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L68-L87) and pass `{ skipMetaUnminimize: true }` so `_restoreWindowManager()` is guaranteed on lock-screen transitions.
   - **Enforce modal, workspace, and accessibility boundaries (`[CRIT-01]`):** Check `Main.modalCount === 0`, `St.Settings.get().enable_animations`, and `located_on_workspace` in [extension.js:130-161](file:///home/kylebaker/dev/git/gnome-magic-lamp/extension.js#L130-L161), and insert reparented actors _below_ `Main.modalDialogGroup` in [src/abstract/common.js:205-206](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L205-L206).
   - **Prevent double/missed Mutter completions & handle actor destruction (`[HIGH-03]`, `[HIGH-04]`, `[HIGH-05]`):** Guard `_completed` once per effect, connect `'kill-window-effects'` and `actor.connect('destroy', ...)`, and make `patchWindowManagerHooks` atomic.
   - **Remove EGO review blockers (`[MED-01]`, `[MED-04]`, `[MED-06]`):** `git rm --cached schemas/gschemas.compiled`, exclude `gschemas.compiled` from the `.zip` bundle and `tools/smoke-test`, remove `this.*` GTK widget retention and `Gtk.ComboBoxText` in `prefs.js`, update `"description"` (`minimize and unminimize`), and verify `"51"` eligibility on EGO.
   - **Eliminate blind upgrade execution in `./tools/build` (`[CRIT-02]`):** Replace `./tools/update` in [tools/build:4](file:///home/kylebaker/dev/git/gnome-magic-lamp/tools/build#L4) with `npm ci --ignore-scripts`.

2. **Hardening & Stability (Next Milestone)**
   - **Mitigate compositor DoS (`[HIGH-02]`, `[MED-05]`):** Clamp `DURATION`, `X_TILES`, and `Y_TILES` to `SETTING_RANGES` in `common.js`, add `MAX_CONCURRENT_EFFECTS = 6`, stop calling `dash._redisplay()` on every transition, and add `<choices>` / `<range>` tags to the `.gschema.xml`.
   - **Stop logging raw window titles & harden logger (`[HIGH-06]`):** Replace `meta_window.get_title()` with `get_wm_class()` in `_getIcon` logs and strip ASCII/C1 control characters in `src/utils/logger.js`.
   - **Fix Left/Top frame-0 deformation snap & `v.tx`/`v.ty` finity (`[MED-03]`):** Add `* this.k` at [src/abstract/common.js:477](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L477) and [src/abstract/common.js:506](file:///home/kylebaker/dev/git/gnome-magic-lamp/src/abstract/common.js#L506), check `Number.isFinite(v.tx) && Number.isFinite(v.ty)`, and add frame-0/frame-1 identity assertions + `tools/fuzz-gjs.js` to CI.
   - **Harden CI/release & developer scripts (`[MED-02]`, `[MED-07]`, `[MED-08]`):** Pin GitHub Actions to commit SHAs (replacing `softprops/action-gh-release` with `gh release create`), add `permissions: contents: read` to `ci.yaml`, validate `$UUID` regex in scripts, and capture `origShouldAnimate` in a closure in `shellCompat.js`.

3. **Refactoring, DRY & Documentation (Ongoing Hygiene)**
   - **Consolidate duplicated deformation & WM compat helpers (Section 6):** Unify `_deformLeft`/`_deformTop` and `_deformRight`/`_deformBottom` into shared axis-agnostic math helpers, deduplicate monitor lookup, migrate `prefs.js` to `Adw.ComboRow`/`Adw.SwitchRow` + `Gio.Settings.bind`, and extract a reusable GitHub Actions workflow.
   - **Clean up metadata, SPDX license, and docs (`[LOW-01]`–`[LOW-04]`, Section 7):** Prefer `meta_window.get_icon_geometry()` before Overview Dash, fix `"license": "GPL-3.0-or-later"` and `"engines": { "node": ">=22.15.0" }` in `package.json`, delete `tools/build-deprecated`, remove `'use strict';` from ES modules, add explicit `GTypeName`s, and add JSDoc + private Shell API documentation to `README.md`.
