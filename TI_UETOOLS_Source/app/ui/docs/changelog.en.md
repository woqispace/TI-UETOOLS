~~~~~~!!! V1.5.0 !!!~~~~~~

## V1.5.0 · 2026-12-18

- Find KissE next to the asset browser under Assets. Extract Blueprint strings, send JSON files for translation, and verify Unicode bytecode with UAssetGUI before replacing backed-up assets. Task tabs now sit above paths. The changelog is at the bottom right of Home.
- AI Text Translation under Text handles individual strings, CSV, JSON, lists and text lookup exports. Actions are left-aligned. Edit style notes, import or export fixed terms, validate terms and placeholders, retry missing translations and resume batches. The chat assistant and floating button were removed. Provider settings are retained.

~~~~~~!!! V1.4.0 !!!~~~~~~

## V1.4.0 · 2026-12-13

[NEW]
- Added a draggable TI Assistant with streaming replies, a stop button, chat history and context summarization.
- Added 12 provider options including local Ollama and custom endpoints. Fetch available models, test connections and adjust reasoning effort. Windows DPAPI encrypts each provider's key separately.
- The assistant can search translation tables, export and import locres files, and build PAK archives. Access defaults to read-only. Writes can require confirmation or run with full access.

[IMPROVED]
- The Changelog button now sits at the bottom left of the Home content area. The assistant starts at the bottom right.
- Hold Tab to open the eight-tool wheel. Release at the center to stay on the current page. Double-tap Tab to return Home.
- All four shortcut fields are aligned and individually configurable. The sidebar hides tool versions, retains the development status and labels the UTOC entry “Workflow”.

[FIXED]
- Fixed uneven background blur when changing themes or languages in Appearance. A full-window dim overlay takes over at low frame rates or when animations are disabled.

~~~~~~!!! V1.3.6fix !!!~~~~~~

## V1.3.6fix · 2026-12-08

- Hold Tab to open the eight-tool wheel. The UTOC entry is labeled “Workflow”. Move back to the center and release to stay on the current page.
- Double-tap Tab to return home. All four shortcuts can be rebound individually in Settings. Their key fields now share the same size and alignment.
- The sidebar hides tool version numbers and retains the development status indicator.

~~~~~~!!! V1.3.5fix !!!~~~~~~

## V1.3.5fix · 2026-12-06

- Translation table export and import. CSV export preserves existing translations and adds new keys. Completed translations can be written back to locres.
- PAK and IoStore packaging. Fonts and locres are packed into PAK files, and assets into UTOC/UCAS containers. Engine version detection is automatic.
- Workspace management. The toolbox locates working directories after relocation and shows folder sizes for selective cleanup.
- Compatibility fixes. Corrected Node.js, Python and external tool paths, added support for older PAK files, and improved game directory detection and key validation errors.

~~~~~~!!! V1.3.4fix !!!~~~~~~

## V1.3.4fix · 2026-12-04

【New】
- "Generate locres from assets" now exports a usable locres directly from an asset folder, with an optional existing locres as the base.

【Improved】
- Asset scanning is now multi-threaded: large asset trees (40k+ files, 10 GB class) drop from minutes to under two minutes.
- Scanning is full by default and no longer skips large assets; an optional per-file size limit can be set for speed.

【Fixed】
- "Generate locres from assets" no longer fails to start with `WinError 193`.
- Rows with an empty key or empty source text are no longer produced (the layout that stores the source text before the key is now recognised).
- Ticking "template locres" no longer raises a missing-argument error; the template is merged as a base, so entries not found in the assets are kept.
- The tool-path status badge no longer flashes "Missing" when switching tools.
- The zoomed asset list no longer shows the page behind it while scrolling (dark theme).
- The output pane and status bar no longer display elapsed time.

【Notes】
- Without a template, coverage is about 98.5%; pick an existing locres as the template for full coverage.

~~~~~~!!! V1.3.3fix !!!~~~~~~

## V1.3.3fix · 2026-12-02
- Fixed: switching from a tool panel (DUMP / FMODEL / Assets) back to a plain panel (AES / PAK / Text …) wiped the whole start / stop / ready row — `placeActions` matched a stale hidden row through a global `.actions` query. It now only looks inside the panel being rendered, with a visibility fallback.
- Fixed: the DUMP target process was forgotten after “Refresh” or a panel switch, so the second “Start Dumper” claimed no target was selected. The selection is stored in `localStorage['ti-dump-pid']`, restored into the rebuilt dropdown, and resolved with a three-step fallback on start.

~~~~~!!! V1.3.2fix !!!~~~~~~

## V1.3.2fix · 2026-11-29
- New: the Assets tool is split into two sub-pages — “Browse assets” and “JSON ⇄ uasset” — switched with the same sub-tabs PAK uses; the single-file and batch converters now live on the second page, so the browse page is no longer cramped.
- New: **batch** JSON → uasset in the Assets panel — pick a source folder and every `.json` inside is converted to `.uasset` while keeping the sub-folder layout; an empty output means the `_uasset` folder next to the source; progress streams into the output pane (`[3/19] Story\DA_StoryStart.json -> …`).
- New: JSON ⇄ uasset quick convert inside the Assets panel — pick or drop a UAssetAPI-format .json / .uasset, hit “Build uasset” to write it back (companion .uexp included) or “Export JSON” for the reverse direction; an empty output means “same folder as the source, suffix swapped”, and the mapping comes from the .usmap selected in the panel.
- Fixed: in English the top output bar still showed Chinese (`Output path` / `Mapping folder` and the “Empty = default output folder…” placeholder now follow the language).
- Fixed: remaining untranslated labels (`Read from FModel`, `(no .usmap selected)`, …) added to the i18n dictionaries.
- Fixed: the internal build script no longer depends on the removed root-level changelog.md.

~~~~~!!! V1.3.1fix !!!~~~~~~

## V1.3.1fix · 2026-11-28
- Fixed: the history dropdown never appeared (attachHist referenced a `list` variable that only exists in openSelPop, so open() threw right after appending the popup, before setting left/top).
- Fixed: after visiting DUMP, the whole action row (start / export / list) was gone on every other panel (DUMP physically moves run/stop/status into .tp-acts and never moved them back).
- Fixed: locres output was not a real UE container (the old writer copied a 12-byte header with no LOCRES_MAGIC). import/build now convert to UE v3 (magic + CityHash64) through the bundled locresconv.exe, and warn if conversion fails.
- Fixed: dropping a .ttf/.otf/.ttc did nothing (fonts were classified as `font` while the field's pick key is ttf/otf/ttc).
- Fixed: dropping a .utoc/.ucas into IoStore did nothing (they were classified as `pak`).
- Fixed: dropping a folder reported "Failed to fetch" (browsers cannot read a real path, but we still uploaded 0 bytes). Folders are no longer uploaded; we use the native drop channel and fall back to the folder picker after 700 ms, logging to cache\drop.log.
- Fixed: "specify host" failed with `expected string or bytes-like object, got 'bool'` (checkbox defaults are booleans but were run through token substitution).
- Fixed: optional arguments left a dangling flag (--name / --host / -o); every flag+value pair in catalog.json is now a conditional `{k:param:flag}` token (14 places).
- Fixed: the "keep holding to stop" progress bar escaped the card (it now sits right under the Stop button, with the hint appended to the status line).
- Fixed: dropping a .locres landed in the asset path field (candidate inputs were only searched inside .params/.tool panel, not #locresbox); temporary `cache\\drop` paths are no longer saved to the history dropdown.
- Fixed: an empty output console left a stray shadow strip (it no longer occupies space when empty, and inline box-shadow is cleared).

~~~~~!!! V1.3.0 !!!~~~~~~

## V1.3.0 · 2026-11-27
- DUMP: injection actually works now (Win32 handle APIs lacked restype/argtypes, so the module handle was truncated to 32 bits and LoadLibraryW resolved to garbage)
- DUMP: completion is decided by watching the output folder (1000+ files and a .usmap within ~12s), not by the IPC status file
- DUMP: a single "Launch Dumper" button (a stale id-less button used to stack on top of #run)
- DUMP: non-UE targets are refused by default
- Output bar: only DUMP uses "mapping path" (follows Settings → Mappings); text/PAK/FModel use "output path", empty by default with the default shown as placeholder, one-off per run
- Output log: selectable and copyable; new "Export" writes the full log to <outdir>\logs\TI-log-<ts>.txt and opens the folder
- Output log: a 2s heartbeat keeps showing "running… Ns" while a task is quiet
- Signature bypass: "指定宿主" works (boolean checkbox defaults were fed into a regex substitution)
- Signature bypass: temp build dir moved into the toolbox cache instead of %TEMP%
- Signature bypass: the panel shows the previously picked .exe instead of claiming "pick a target process"
- Path inputs: per-module memory for this session only; tools no longer inherit each other's path
- Performance: vsync switch + 30–200 fps slider (page-side governor); "disable animations" now really stops menu/switch/zoom animations
- Interaction: wheel keeps scrolling the page at list edges; scroll hints are one layer, fade out, stay inside their card; dark theme uses light hints
- Zoom: grows from the source card (FLIP, non-uniform, blurred), menu-style scrim; the window itself has no third background
- Dropdowns/history: solid themed fields, two-card popover, search and edge hints on long lists, native tooltip ghost removed
- Settings: new Save button; Mappings / AESKEY folder / default output dir editable; AES accepts 32/64 hex and is written 0x-prefixed to FModel
- FModel: resolves the .pak folder, writes mapping and AES, closes the running instance first, no duplicated Exports path
- Assets: folder tree expands level by level, each level shows item counts and type badges
- Assets: double-click a .uasset / .umap to open it in UAssetGUI (mapping is passed along when configured)
- Assets: new search box filters by file name or path and auto-expands the folders that contain hits
- Assets: new Zoom button expands the whole panel; Esc or "Restore" returns
- Asset listing is now complete (the backend used to treat limit=0 as the default 1200 rows, hiding top-level folders)
- Asset list text is darker across all three themes
- LOCRES: four-column table (# / KEY / source / translation) showing every entry, no longer cut at 600
- LOCRES: new search box filters key / source / translation, keeping original row numbers
- LOCRES: double-click a translation to edit it, then "Write back" rewrites the original .locres; the original is backed up to cache\backup as name_timestamp
- LOCRES: new Zoom button, same full-window behavior as the asset panel
- Every file input now also has a Browse button next to drag-and-drop; directory inputs do not
- Dropped files are uploaded to cache\drop and the path is filled in (WebView2 exposes no real file path)
- Dropping a .usmap adds it to Quick mapping and selects it
- "Clear cache" now really clears stored paths (it used to remove only the hist: prefix)
- The status line (Ready / Running… Ns) is back to the right of the buttons, no longer pushed to the panel bottom
- Custom scrollbars can be dragged, clicked on the track, and appear on hover
- Example paths in Settings are neutral now (D:\Tools\...), no local machine paths
## V1.2.8fix · 2026-11-25
- Fixed a bunch of bugs.

## V1.2.7 · 2026-11-25
- Assets view is now a folder tree: expand level by level with per-folder counts, so you can see where each asset lives
- Darker text for the asset list (readable on light and pink themes)
- A dropped or picked .locres is parsed immediately; the extra "View" button is gone
- Fixed "Clear cache" not clearing path history (it only removed the hist: prefix; the real keys are dirhist:/toolhist:/dir:)
- Fixed drops doing nothing: WebView2 does not expose the real file path, so the file is uploaded to a local temp folder and that path is filled in
- Drop targets are resolved per input: directory inputs ignore files, file inputs accept them

## V1.2.1 · 2026-11-25
- Fixed the task status sticking at "running" after switching tools: every tool now keeps its own job and output, and the progress/result is restored when you come back.
- Fixed the UI not refreshing while a task kept running in the background: polling is now per tool, switching pages no longer interrupts a running job.
- The hold-to-stop progress bar now sits right under the Stop button and matches its width.
- Version 1.2.1

~~~~~!!! V1.2.0 release !!!~~~~~~

## V1.2.0 · 2026-11-25
- Added Blender-style hotkeys: hold `Tab` for the tool wheel, hold `~` for the current tool's sub-task wheel; release to switch with the same transition as a mouse click
- Added hotkey rebinding: Settings → Hotkeys (collapsed by default) rebinds the tool wheel, sub-task wheel and start/stop, with reset to defaults
- Improved wheel motion: items pop in top-to-bottom with a blur; cancelling gathers them toward the centre, scales them down and fades them out
- Added PAK module: Unpack and Pack merged into one section, with unpack/pack for both Plain PAK and IoStore
- Improved theme consistency: the pink theme now uses a soft pink selected state instead of grey-blue
- Fixed the updated build failing to start: the PyInstaller onefile parent removes its extraction folder, and the child inherited that path and could not load the Python DLL; the updater now clears the inherited environment first
- Fixed a failed upgrade leaving no app behind: the updater waits for the old process, retries the rename, starts the new build and cleans up, falling back to the old build on failure
- Changed update entry point: the sidebar badge is a hint only and opens Settings → Version; once an update is found the button switches from Check to Update
- Changed check policy: one automatic check per launch (the previous 6-hour throttle is gone)
- Changed update flow: download → extract → confirm (later / restart now) → swap the executable → clean up old and temporary files

## V1.1.5 · 2026-11-25
- Every server-side update error (GitHub request failed / download failed / already up to date / unpack failed …) now follows the interface language; the English UI no longer mixes in Chinese
- The version suffix (fix) is rendered at 40% of the main number and raised, so it no longer competes with the version itself

## V1.1.4 · 2026-11-25
- Fixed the double dropdown on path inputs: the browser's own list and the toolbox's custom list were drawn on top of each other. Only the custom list remains — click the field to open it, click an entry to fill it
- The top "game folder", tool paths and asset path all share that one dropdown style, matching the theme
- The record list is height-capped: it no longer pushes past the window, extra entries scroll; when the field sits low it opens upwards instead
- History is really persisted now: it used to be lost on every restart, it now lives in `webdata` next to the exe and is only cleared by "Settings → Clear cache"
- Restarting no longer stuffs the previous path back into the field: the field starts empty, one click opens the history; "Start / Open tool folder" still reuse the last path
- Dropdowns and placeholders follow the theme (unselected state uses a light pink-grey instead of system black)
- Fixed text that ignored the theme after switching (version pane "Current version", About heading, AES KEY labels)
- History text is darker, and the most recent path is highlighted with the theme colour and a "recent" marker
- The version label can carry a suffix such as `fix` (comparison and update check still read the numbers only)
- Switching language blurs the whole window for a moment (~0.4 s) and swaps the text at peak blur, so words no longer jump abruptly
- Fixed the last step of self-update: overwriting a running exe always failed; it now renames the old exe, moves the new one into place and relaunches
- Fixed garbled Chinese paths after picking a file/folder (PowerShell pipes used the OEM code page; output is now forced to UTF-8 with a GBK fallback)
- Filled the remaining English gaps: version pane hints, repository placeholder, folder-error prefixes
- The suffix in the big version number is smaller now, keeping the main number prominent

## V1.1.3 · 2026-11-24
- Fixed the language pick losing its selected state after a theme switch: theme buttons now only toggle their own highlight
- Pink theme details: asset/LOCRES empty states, sidebar captions, AES KEY pill and the "collected" badge, key source labels and copy buttons, changelog body — all follow the theme
- Fixed updating: a new release can now be downloaded and replace the old build instead of just showing a badge
- The "Update now" badge moved to the bottom-right of the sidebar, on the same row as settings; one click downloads, replaces and restarts
- Downloads are validated (asset type and PE header); a release that is not newer is rejected
- Fixed the black flash on startup: the window backdrop used to fall back to near-black, it now follows the theme and defaults to light
- The selected state of "Interface language" follows the theme (dark / light / pink), no longer a pink ring everywhere
- The pink theme's sidebar "intro" strip is light pink, matching the palette

## V1.1.2 · 2026-11-24
- Switching menu tabs no longer replays the animation; it plays again only after the menu is closed and reopened
- Interface language supports Simplified Chinese / English; menus, settings and tool panels follow the switch
- New pink theme alongside dark and light, applied immediately and saved to the config

## V1.0.0 · 2026-11-22

### New features
- Asset viewer: point it at an unpacked Content folder and it lists the uasset / umap / uexp files with counts
- LOCRES viewer: pick a .locres and read key / source / target plus the entry count
- Mappings folder: set one directory in Settings and every panel can switch between the .usmap files inside
- Path history: path inputs remember what you used; click to pick from the list
- Status dots: "installed / missing / default" per path, green when ready, red when absent
- Version pane: shows the current version and can check a GitHub repository for updates
- DUMP panel: list target processes, set a pre-injection delay, inject the DLL and launch the dumper
- Themes: dark and light, applied immediately and saved to the config

### What was done
- All seven tool modules are panel-based with one shared layout and interaction model
- Unified black-and-white styling for inputs, dropdowns, switches and badges
- Transitions and pop-up animations rebuilt from scratch, smoother switching
- Per-module paths and parameters persist independently; paste a path or pick it manually
- The About page gained a feature list, advantages, workflow and disclaimer
