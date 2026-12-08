# Enhancements — GNOME Magic Lamp

This document tracks planned architectural improvements and follow-up work deferred beyond minimal bug fixes.

---

## Animate a `Clutter.Clone` Overlay Instead of Reparenting `MetaWindowActor`

### Status

Proposed (deferred in favor of the minimal isolated `gnome-magic-lamp-overlay` `Clutter.Actor` container fix).

### Background

During minimize/unminimize investigation on GNOME Shell 51 (Wayland, dual-monitor), reparenting a live `MetaWindowActor` directly into `Main.uiGroup` caused two observable issues:

1. **Stacking conflict (`uiGroup` index `0`):** When a window actor sat directly inside `Main.uiGroup` as a sibling of `global.window_group`, focus/stacking changes lowered the actor via its current parent (`parent.set_child_below_sibling(actor, null)`) from the top of `Main.uiGroup` to index `0` — underneath `global.window_group` and `Main.layoutManager._backgroundGroup` (the desktop wallpaper on both monitors). The animation still ran all 25 frames (`400 ms`, `11,025` vertices) invisibly behind the wallpaper.
2. **Reparenting overhead & side effects:** Removing a live `MetaWindowActor` from `global.window_group` still has three smaller drawbacks even when wrapped inside a dedicated per-effect `gnome-magic-lamp-overlay` container:
   - Temporarily unmaps/invalidates the actor's allocation (`alloc=false`, `views=0`) until the next stage relayout (`+4–10 ms` delay before `stage-views` recovers).
   - Re-inserting `actor` via `originalParent.add_child(actor)` on teardown places it at the top of `global.window_group` instead of its original stacking slot.
   - Any Mutter path or third-party extension assuming `actor.get_parent() === global.window_group` sees a temporary parent mismatch while the transition is active.

### Proposed Design

Leave `MetaWindowActor` permanently untouched inside `global.window_group` and animate a non-reactive `Clutter.Clone` in `Main.uiGroup`, matching GNOME Shell's own `workspaceAnimation.js` and `gdm/util.js` patterns:

1. On transition start (`minimize` or `unminimize`), create a `Clutter.Clone({ source: actor, reactive: false })` positioned at `(actor.get_x(), actor.get_y())` with `actor`'s size.
2. Insert the clone into `Main.uiGroup` beneath `Main.layoutManager.modalDialogGroup` (`Main.uiGroup.insert_child_below(clone, modalGroup)`).
3. Keep the real `MetaWindowActor` inside `global.window_group` with `actor.hide()` while the clone animates (`Clutter.Clone` paints hidden sources independently via Clutter's clone-paint path without sharing `visible`).
4. Attach `MagicLampMinimizeEffect` / `MagicLampUnminimizeEffect` to `clone` (with `Clutter.Timeline` bound to `clone`), while preserving lookup by source `MetaWindowActor` (e.g., via a `WeakMap<Meta.WindowActor, Effect>` in `extension.js`).
5. On teardown (`destroy()`), remove the effect, detach and destroy `clone`, restore `actor` visibility as appropriate for the transition outcome, and invoke the original `completed_minimize` / `completed_unminimize` callback exactly once.

### Edge Cases & Implementation Notes

- **Visibility lifecycle (`hide()` / `show()`):**
  - **Minimize completion/abort:** `clone` is destroyed and `original_completed_minimize(actor)` hides `actor`.
  - **Unminimize completion:** call `actor.show()` (when `!_actorDestroyed` and not canceled by an immediate re-minimize) alongside `original_completed_unminimize(actor)` so the window becomes visible without flickering or double-painting.
  - **Rapid flip-flop (`minimize` -> `unminimize` and `unminimize` -> `minimize`):** ensure tearing down the prior clone leaves `actor` in the exact state expected by the replacement transition, and never triggers `meta_window.unminimize()` when `skipMetaUnminimize` is `true`.
  - **`kill-window-effects` & `disable()`:** destroy all clones cleanly and ensure unminimizing windows are not left stuck hidden (`actor.visible === false`).
  - **`actor::destroy`:** disconnect and destroy `clone` immediately without calling `actor.show()` or `meta_window.unminimize()`.
- **Offscreen texture dimensions & CSD shadows:** Verify `Clutter.DeformEffect` on `Clutter.Clone` handles Wayland client-side decorations, subsurfaces (Electron/Chrome), fractional/mixed HiDPI scaling, and slightly padded offscreen allocations (e.g., `1923x1083` for a `1920x1080` window).
- **Timeline frame clock:** Confirm `new Clutter.Timeline({ actor: clone, duration })` acquires the expected monitor frame clock on dual-monitor and mixed-refresh-rate setups without frame skips.
- **Mutter surface visibility during unminimize:** Verify `Clutter.Clone` still renders the window's retained Wayland buffer cleanly when unminimizing a previously hidden window before `actor.show()` is called.
- **No stacking-order mutation:** Because `MetaWindowActor` never leaves `global.window_group`, `_originalParent` / `_overlayContainer` / `_restoreActorParent` can be retired completely.

### Verification Plan

- Update `tests/helpers/gjs-env.js`, `tests/effects.test.js`, and `tests/extension-prefs.test.js` with `Clutter.Clone` mocks covering minimize, unminimize, rapid flip-flop, `kill-window-effects`, `actor::destroy`, `monitors-changed`, privileged modals, and `disable()`.
- Run the full suite (`prettier`, `npm run lint`, `npm test`, `npm run test:fuzz`, `make -f tools/Makefile`).
- Live-test on Wayland across GNOME Shell `49`, `50`, and `51` (native Wayland and XWayland apps, maximized and unmaximized, dual monitors with dock on primary monitor, workspace switching, and co-installed extensions such as `ubuntu-dock`, `gnome-wobbly-windows`, `burn-my-windows`, `desktop-cube`, and `tiling-assistant`).
