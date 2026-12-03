# GNOME Magic Lamp for GNOME Shell

[![Build and Release Extension](https://github.com/kyleabaker/gnome-magic-lamp/actions/workflows/release.yaml/badge.svg)](https://github.com/kyleabaker/gnome-magic-lamp/actions)
![CI Status](https://github.com/kyleabaker/gnome-magic-lamp/actions/workflows/ci.yaml/badge.svg)
[![Latest Release](https://img.shields.io/github/v/release/kyleabaker/gnome-magic-lamp)](https://github.com/kyleabaker/gnome-magic-lamp/releases)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)

GNOME Magic Lamp is a window minimize and unminimize animation effect for GNOME Shell inspired by Compiz.

[<img src="assets/screenshot.png" width="100%">](https://www.kyleabaker.com/goodies/linux/gnome-magic-lamp-for-gnome-shell/)

### Quick Install (One-Liner)

If you have `curl` and `jq` installed, you can install the latest release directly without cloning the repository:

```bash
(
  TMP_DIR=$(mktemp -d)
  trap 'rm -rf "$TMP_DIR"' EXIT
  URL=$(curl -fsSL --proto '=https' --tlsv1.2 \
    https://api.github.com/repos/kyleabaker/gnome-magic-lamp/releases/latest \
    | jq -er 'first(.assets[] | select(.name | endswith(".zip")) | .browser_download_url)')
  curl -fsSL --proto '=https' --tlsv1.2 -o "$TMP_DIR/extension.zip" "$URL"
  gnome-extensions install --force "$TMP_DIR/extension.zip"
)
```

> **Note:** After running this, log out and log back in for GNOME Shell to detect the extension. Then enable it via the "Extensions" app.

### Contributions

Got ideas, suggestions, or found a bug?  
[Open an issue on GitHub](https://github.com/kyleabaker/gnome-magic-lamp/issues) or submit a **pull request**.

### Build from Source

To build and install this extension from source, ensure you have the standard build utilities and GNOME development tools installed.

#### 1. Install Build & Test Tools

- **Ubuntu/Debian:** `sudo apt install build-essential libglib2.0-bin zip jq python3 gjs npm`
- **Fedora:** `sudo dnf install make gcc glib2 zip jq python3 gjs npm`
- **Arch:** `sudo pacman -S base-devel glib2 zip jq python gjs npm`
- **Node.js:** Requires **Node.js >= 22.15.0** (uses `node:module` `registerHooks` for the GJS test harness).

#### 2. Compilation & Installation

Run these commands from the project root directory:

- **Run lint, automated unit/fuzz tests, and smoke checks:** Verifies formatting, linting, unit tests, GJS property/fuzz tests, GJS runtime compatibility, and bundle integrity.
  ```bash
  npm run lint && npm test && npm run test:fuzz && npm run test:smoke
  ```
- **Smoke-test on a new GNOME Shell release (optional):** Launch a nested GNOME Shell session with `dbus-run-session -- gnome-shell --devkit` (GNOME 49+) and verify minimize/unminimize animations with `journalctl /usr/bin/gnome-shell -f`.
- **Build the package:** Creates a lean, EGO-ready `.zip` file in the `dist/` folder.
  ```bash
  make -f tools/Makefile
  ```
- **Install locally:** Compiles schemas and deploys the extension to your local GNOME folder.
  ```bash
  make -f tools/Makefile install
  ```

#### 3. Activate the Extension

GNOME Shell (49–51, Wayland) requires a session refresh to detect new local extensions:

- **Reload session:** Log out and log back in.
- **Enable:** Use the **Extensions** app or run:
  ```bash
  gnome-extensions enable gnome-magic-lamp@kyleabaker.github.com
  ```

### Release Process

To share a new version on the GitHub Releases tab:

1.  **Update Version:** Increment the integer `version` field in `metadata.json` (and optionally `package.json`).
2.  **Generate Bundle:** Run `make -f tools/Makefile` to generate the latest `.zip` in the `dist/` directory.
3.  **Publish on GitHub:**
    - Navigate to **Releases** > **Draft a new release**.
    - Tag the version (e.g., `v1.0.0`).
    - Upload the `.zip` file located in the `dist/` folder.
    - Click **Publish release**.

### Automated Release Process

This project uses GitHub Actions to automate the creation of releases. When you are ready to publish a new version, follow these steps:

1. **Update Version:** Increment the integer `version` field in `metadata.json` (GNOME Extensions requires a positive integer; ensure your changes are committed).
2. **Tag the Release:** Create a new git tag and push it to GitHub.

```bash
# Replace v1.0.1 with your new version number
git add .
git commit -m "Update to version 1.0.1"
git tag v1.0.1
git push origin main --tags
```

3. **Automated Build:** GitHub Actions will automatically:
   - Detect the new tag.
   - Install build dependencies and run the `Makefile`.
   - Generate the extension bundle.
   - Create a new GitHub Release with the `.zip` file attached as a downloadable asset.

4. **Verify:** After about 60 seconds, check your **Releases** tab on GitHub to see the new version and its compiled extension package.

## Private GNOME Shell APIs & Compatibility

Because GNOME Shell does not expose a public extension API for suppressing or replacing stock window minimize/unminimize animations, this extension isolates all private Shell API interactions in [`src/utils/shellCompat.js`](src/utils/shellCompat.js):

- **`Main.wm._shouldAnimateActor`**: Temporarily wrapped to suppress stock minimize/unminimize animations when invoked from `_minimizeWindow` / `_unminimizeWindow`, while passing all other animation types through untouched.
- **`Main.wm._shellwm.completed_minimize` & `Main.wm._shellwm.completed_unminimize`**: Replaced with no-ops while enabled and invoked directly once each Magic Lamp `Clutter.DeformEffect` finishes (or falls back) so Mutter's transition reference counts remain balanced.
- **`Main.overview.dash._box` / `_dashContainer` & `_redisplay`**: Probed defensively as a secondary icon-geometry fallback when `meta_window.get_icon_geometry()` is unavailable; `_redisplay()` is only triggered when the dash container currently has zero children.

Patching is **atomic** — if any required private `Main.wm` or `_shellwm` method is renamed or removed in a future GNOME Shell beta, `patchWindowManagerHooks()` logs a warning and leaves GNOME Shell's stock animations untouched. When testing a new GNOME Shell beta, verify these four symbols in a nested session (`dbus-run-session -- gnome-shell --devkit`).

## Troubleshooting

In case of an update error, log out and log back in to reload GNOME Shell.

## License

This extension is distributed under the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.
