# DiskVerse

**An open-source, cross-platform 3D disk analyzer: see your drive as a solar system, check exact numbers in a synced table, and safely clean up developer caches.**

DiskVerse runs on macOS, Windows and Linux. It is built with Tauri v2 (a Rust backend in a native webview) and React Three Fiber.

![DiskVerse: your home folder as a solar system](docs/screenshots/overview.jpg)

- **3D Solar System Explorer.** The folder you are in is the **star**. Its subfolders are **planets** (the largest 40). Each planet's subfolders are **moons**, and files over 1 MB form an **asteroid belt**. Double-click a planet to warp into it.
- **Precision 2D table.** A sortable table that stays in sync with the 3D view.
- **Smart Cleanup.** Finds `node_modules`, `target`, virtualenvs, `__pycache__`, Gradle and Xcode caches, and build output, but only when a project marker confirms them. Docker usage is shown read-only.
- **Hardened local Dev REST API.** Off by default. Comes with a Postman collection.

## Install

**macOS or Linux:** paste this into Terminal.
```bash
curl -fsSL https://raw.githubusercontent.com/PRAVEENCHOURASIA01/DiskVerse/main/install.sh | bash
```

**Windows:** paste this into PowerShell.
```powershell
irm https://raw.githubusercontent.com/PRAVEENCHOURASIA01/DiskVerse/main/install.ps1 | iex
```

The installer downloads the latest release, installs it and opens DiskVerse. On macOS it goes into `/Applications`. On Windows it installs for your user only, with no admin prompt. On Linux it uses the `.deb` through apt when that's available, and otherwise installs the AppImage to `~/.local/bin` with a menu entry.

**Or download directly:**

| | |
|---|---|
| macOS (Apple Silicon + Intel) | [**DiskVerse-macOS.dmg**](https://github.com/PRAVEENCHOURASIA01/DiskVerse/releases/latest/download/DiskVerse-macOS.dmg) |
| Windows 10/11 | [**DiskVerse-Windows-setup.exe**](https://github.com/PRAVEENCHOURASIA01/DiskVerse/releases/latest/download/DiskVerse-Windows-setup.exe) · [.msi](https://github.com/PRAVEENCHOURASIA01/DiskVerse/releases/latest/download/DiskVerse-Windows.msi) |
| Linux (x86_64) | [**.AppImage**](https://github.com/PRAVEENCHOURASIA01/DiskVerse/releases/latest/download/DiskVerse-Linux.AppImage) · [.deb](https://github.com/PRAVEENCHOURASIA01/DiskVerse/releases/latest/download/DiskVerse-Linux.deb) · [.rpm](https://github.com/PRAVEENCHOURASIA01/DiskVerse/releases/latest/download/DiskVerse-Linux.rpm) |

All versions are on the [Releases page](https://github.com/PRAVEENCHOURASIA01/DiskVerse/releases). Downloaded files trigger a one-time OS warning because the builds aren't signed with a paid certificate; see [Opening a downloaded build](#opening-a-downloaded-build-unsigned) below. The install commands above don't have this problem.

---

## Screenshots

| | |
|---|---|
| ![Type lens: a ringed gas giant for a media folder, a cratered archive world and an ocean planet for images](docs/screenshots/type-lens.jpg) | ![A code folder as a dark world with glowing circuit-city lights on its night side](docs/screenshots/code-world.jpg) |
| **Type lens.** Each folder becomes a world based on what it holds: gas giants for media (rings over 10 GB), cratered rock for archives, oceans and clouds for images. | **Code worlds** show glowing city lights on their night side. Every planet is lit by the star, so it has a day side, a twilight edge and a night side. |
| ![A selected planet with the telemetry inspector on the left and the folder index on the right](docs/screenshots/inspector.jpg) | ![Smart Cleanup listing node_modules, Rust target and Xcode DerivedData folders, none selected](docs/screenshots/cleanup.jpg) |
| **Inspector and index.** Click a planet to lock the camera onto it and see its sizes, counts and orbit. The table stays in sync with the 3D view. | **Smart Cleanup** lists only marker-verified caches and build output. Nothing is preselected, and everything goes to the Trash. |

<sub>Screenshots use the built-in demo data, not a real disk.</sub>

## Privacy guarantees

| Guarantee | How it's enforced |
|---|---|
| **100% offline** | No telemetry, analytics or update checks. The CSP only allows `ipc:` connections. |
| **Metadata only** | The scanner calls `symlink_metadata` / `read_dir`. File contents are never opened or read. |
| **Nothing is deleted silently** | Items move to the OS Trash / Recycle Bin, and only after you confirm. Nothing is ever preselected. |
| **Minimal webview powers** | There's no `tauri-plugin-fs` and no `tauri-plugin-shell`. The only capabilities are `core:default` + `opener:default`. All filesystem access happens in audited Rust commands, and those commands refuse any path outside the current scan. |
| **Docker is read-only** | `docker system df` only. `docker system prune -f` runs only after you confirm it explicitly, and volumes are never pruned. |

The HUD shows a badge for the access level:
- **Green shield, "Full Disk Access • Metadata Only":** DiskVerse can read the whole disk.
- **Amber shield, "Limited Access — Grant Access" (macOS):** one click opens *System Settings → Privacy & Security → Full Disk Access*. Folders it can't read are counted and reported, never silently hidden.

## Features

### Cosmic metaphor (works at any depth)
- **Star** = the current folder, placed at the origin.
- **Planets** = the largest 40 subfolders, sorted by physical size. Any further subfolders merge into one dashed-ring **cluster planet** labelled `+N smaller folders (XX GB)`. Clicking it opens the table filtered to those folders.
- **Moons** = up to 12 of a planet's own subfolders. They appear only on the hovered or selected planet.
- **Asteroid belt** = the folder's largest 20 files over 1 MB. All of them are drawn as one `THREE.InstancedMesh`, and picking uses an analytic ray–sphere test instead of per-mesh raycasting.
- **Area-proportional sizing:** `radius = MAX · sqrt(bytes / maxBytes)`, clamped to `[MIN, MAX]`.
- **Lenses:**
  - **Size:** a luminous palette. Items over 1 GB glow amber and items over 10 GB glow crimson.
  - **Age:** under 7 days is blue/white, under 6 months is gold, and over a year untouched is deep red.
  - **Type:** procedural GLSL biomes: code grid, media gas giant, image ocean/forest, archive rock and document dunes.
- **Quality toggle:**
  - **High:** shaders and bloom.
  - **Performance:** standard materials and no post-processing. This is the default on Linux/WebKitGTK.

### Accurate disk accounting
- **Physical size.** On Unix this is `st_blocks × 512`, so iCloud "dataless" files count as 0 B. On Windows it is `GetCompressedFileSizeW`, and cloud placeholders (`OFFLINE`, `RECALL_ON_OPEN`, `RECALL_ON_DATA_ACCESS`) count as 0 B.
- **Hard links** are counted once. Only files with `nlink > 1` enter the `(dev, ino)` dedup set.
- **Symlinks** are never followed or counted.
- **The scan stays on one filesystem.**
  - It never crosses into network shares, external disks or Time Machine snapshots.
  - On macOS, a scan of `/` also allows the APFS Data volume behind `/Users` and other firmlinks.
- **Virtual filesystems are skipped:** `/proc`, `/sys`, `/dev` and `/run` on Linux, and `/System/Volumes/Data` and `/dev` on macOS.
- **Live progress:** progress events arrive every 100 ms, you can cancel at any time, and unreadable folders are counted.

### Smart Cleanup rules
| Candidate | Flagged only if |
|---|---|
| `node_modules` | the parent folder has `package.json` |
| `target` | the parent folder has `Cargo.toml` |
| `.venv` / `venv` | the folder contains `pyvenv.cfg` |
| `__pycache__` | always (bytecode only) |
| `.gradle` | the parent folder has `build.gradle(.kts)` / `settings.gradle(.kts)` |
| `DerivedData` | it sits at `…/Developer/Xcode/DerivedData` |
| `~/Downloads` | it is over 500 MB **and** nothing in it changed for 90+ days |
| `build` / `dist` | the parent has a marker (`package.json`, `Cargo.toml`, `pom.xml`, `build.gradle`, `pyproject.toml`, `CMakeLists.txt`) **and** the folder holds no `.ts/.tsx/.rs/.py/.java/.cpp` files |

The `build` / `dist` rule is strict. For example, a `dist/` that ships `.d.ts` declarations is never flagged. If a folder is too large to inspect completely (over 50,000 entries), DiskVerse leaves it alone.

## Opening a downloaded build (unsigned)

DiskVerse is open source and isn't signed with a paid Apple or Microsoft certificate, so a file downloaded in a browser gets a warning the first time you open it. The one-line install commands avoid this.

**macOS (Gatekeeper):**
1. Open the `.dmg` and drag DiskVerse to Applications.
2. Right-click DiskVerse, choose **Open**, then click **Open** again. Alternatively, go to *System Settings → Privacy & Security*, scroll down, and click **Open Anyway**.
3. If macOS says the app is "damaged", clear the quarantine flag:
   ```bash
   xattr -dr com.apple.quarantine /Applications/DiskVerse.app
   ```
4. For complete results, grant **Full Disk Access** using the amber badge.

**Windows (SmartScreen):** run the `-setup.exe` or `.msi`. When SmartScreen appears, click **More info → Run anyway**.

**Linux:**
```bash
chmod +x DiskVerse-Linux.AppImage && ./DiskVerse-Linux.AppImage
```
The AppImage needs FUSE 2 (`libfuse2` on Ubuntu/Debian). You can also install the `.deb` or `.rpm` instead.

If you'd rather not run a prebuilt binary, build from source (below).

### Uninstall
- **macOS:** delete `/Applications/DiskVerse.app`.
- **Windows:** Settings → Apps → DiskVerse → Uninstall.
- **Linux:** remove the `.deb`/`.rpm` package with your package manager. For the AppImage, delete `~/.local/bin/diskverse` and `~/.local/share/applications/diskverse.desktop`.

## Building from source

Prerequisites:
- Rust (stable)
- Node 20 or later
- On Linux: `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`

Install the dependencies:
```bash
npm install
```

Run the app in development:
```bash
npm run tauri dev
```

Build installers for your current OS:
```bash
npm run tauri build
```

Run the Rust test suite:
```bash
npm run test:rust
```

`npm run dev` on its own serves the UI in a normal browser with an in-memory **demo backend**, which is handy for UI work. The desktop app never uses it.

To publish a release, bump `version` in `package.json` and `src-tauri/tauri.conf.json`, then push a tag:
```bash
git tag v0.2.0 && git push origin v0.2.0
```
`.github/workflows/release.yml` runs the tests and builds a universal macOS `.dmg`, Windows `-setup.exe`/`.msi` and Linux `.AppImage`/`.deb`/`.rpm`. It then publishes the release and adds fixed-name copies (`DiskVerse-macOS.dmg` and so on). The install scripts and the download links above always fetch those copies from the latest release.

## Dev REST API and Postman

The local API is **off by default**. Turn it on with either:
- the launch flag:
  ```bash
  ./DiskVerse --dev-api
  ```
- or **Settings (⚙) → Local Dev REST API**.

It is hardened as follows:
- It binds only to `127.0.0.1:7420`.
- Each session generates a fresh token from **32 random bytes** (64 hex chars). Every request must include `Authorization: Bearer <token>`. The token is shown in Settings, where you can copy it.
- Any request with an `Origin` header is rejected with **403**. The API sends no CORS headers, so a web page can never call it.
- `Host` must be exactly `127.0.0.1:7420` or `localhost:7420`. Anything else gets **421**, which blocks DNS-rebinding attacks.
- The API is read-only. It cannot delete anything.

| Method | Path | Returns |
|---|---|---|
| GET | `/api/health` | version and a summary of the latest scan |
| GET | `/api/drives` | mounted volumes |
| GET | `/api/node/:id` | a folder node: totals, children, moons, top files, ancestors (`0` = root) |
| GET | `/api/search?q=` | folders and files over 1 MB whose names match |
| GET | `/api/cleanup` | marker-verified cleanup candidates |

Example request:
```bash
curl -H "Authorization: Bearer $DISKVERSE_TOKEN" http://127.0.0.1:7420/api/node/0
```

**Postman:**
1. Import `postman/DiskVerse.postman_collection.json`.
2. Set the `bearerToken` collection variable. `baseUrl` defaults to `http://127.0.0.1:7420`.
3. The *Security checks* folder confirms the 401, 403 and 421 rejections.

## Architecture

```
src-tauri/src
├── model.rs      Flat arena: Vec<DirNode> + string interner, top-20 cap, ancestor-safe removal, search, views
├── platform.rs   Physical size (blocks / GetCompressedFileSizeW), cloud placeholders, device id, exclusions
├── scanner.rs    jwalk + rayon parallel walk, mount guard, hard-link dedup, cancel flag, 100 ms progress
├── trash_ops.rs  Path → arena validation, trash::delete, subtract from node + every ancestor
├── cleanup.rs    Marker-verified candidates (strict build/dist rule)
├── docker.rs     `docker system df` NDJSON + "1.2GB (45%)" size parser, confirmed prune
├── access.rs     Full Disk Access probe, drive list
├── devapi.rs     axum router: Origin → Host → Bearer guard on every route
├── state.rs      Shared AppCore (RwLock<Option<Arena>>) used by IPC and the Dev API
└── commands.rs   Tauri IPC commands
src
├── three/        R3F scene (Cosmos.tsx), biome shaders, projected DOM labels
├── components/   HUD, privacy badge, drawer table, ⌘K search, cleanup modal, settings
└── lib/          zustand store, IPC wrapper, layout/colour maths, browser demo backend
```

**Memory model:**
- Each directory is one `DirNode` with `u32` ids. Every distinct folder name is stored once, in the string interner.
- Individual file paths are never kept. Each folder keeps at most its largest 20 files over 1 MB, and every other file is folded into `other_files_bytes`.
- Totals are rolled up in a single reverse pass. This works because a child's id is always larger than its parent's.

**Tests:** `cargo test` covers:
- the scanner: symlink skipping, `nlink > 1` dedup, the top-20 / over-1 MB cap, exclusions, cancellation, unreadable-folder counting
- trash: ancestor subtraction, and rejecting paths outside the scan
- cleanup: the `build`/`dist` marker and source-file rules
- Docker: parsing `"1.2GB (45%)"` and NDJSON
- the Dev API: Bearer, Origin and Host rejection, and that no CORS headers are sent

## License

MIT
