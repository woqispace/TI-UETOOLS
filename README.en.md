**[简体中文](README.md) | [English](README.en.md)**

<div align="center">

# TI UETOOLS

**An all-in-one desktop toolbox for UE4 / UE5 asset processing and localization**

Key extraction · Unpack / Repack · Text locating · AI translation · locres / Blueprint text localization · Signature bypass

![Version](https://img.shields.io/badge/version-V1.5.0-d6336c)
![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-2b1620)
![UI](https://img.shields.io/badge/UI-简体中文%20%7C%20English-7a4356)

</div>

---

## Overview

TI UETOOLS puts the whole UE4 / UE5 asset-processing and localization workflow into a single window: finding the PAK AES key inside a game, writing translated text back into the packages, and bypassing signature checks — all in visual panels. Paths are remembered once you enter them, long-running tasks have progress bars, and commands and logs stream live at the bottom of the window.

- Single-file portable app — double-click to run; no installer, no registry writes; delete the folder to remove it.
- Simplified Chinese / English UI with three themes: Dark / Light / Pink.
- Current version **V1.5.0** (2026-12-18).

## Download & Install

1. Open [Releases](https://github.com/woqispace/TI-ToolBox/releases) and download the latest `TI_UETOOLS_V1.5.0_Setup.exe` (or the `.zip` source package).
2. Run the installer and follow the wizard to choose an install directory (defaults to `...\TI UETOOLS`).
3. On first launch the "User Guide" and "Changelog" appear automatically; afterwards only when a new version is installed.
4. Alternatively, grab the single `TI UETOOLS.exe` and run it from any folder.

**Requirements**: Windows 10 / 11 (x64), WebView2 runtime (bundled with Win11; usually already installed with Edge on Win10).

Verify: the release page ships a `.sha256`; after downloading you can run `certutil -hashfile TI_UETOOLS_V1.5.0_Setup.exe SHA256` to compare.

## Features

Eight sidebar panels: **Assets / AES Keys / Text / Signature / PAK / FMODEL / DUMP / Workflow**.

| Panel | What it does |
|---|---|
| **Assets** | Asset browser (browse / export `.uasset` and its property tree via UAssetGUI); `JSON ⇄ uasset` conversion in both directions (whole-folder batches); **KissE** batch extraction and write-back of Blueprint text (auto backup before write-back, UAssetGUI verification of Unicode bytecode); browse the asset folder and inspect `.locres` files directly; quick switch of mapping and UE version |
| **AES Keys** | Scan exe (sliding window over 32-byte constants) · Scan code (disassemble MOV/LEA immediates) · **Dump memory** (writable process memory → `<game folder>\mem`) · Scan memory (find plaintext keys in dumps) · Scan text (64-hex strings in scripts / configs / docs) · Decrypt DPAPI caches (optional entropy) · Verify key. Every hit is verified against the PAK index SHA-1 |
| **Text** | Export / import / generate locres from assets / check locres inside PAK; convert fonts to `.ufont`; **Local text locating** (SourceString / FText positions, with-key / without-key, saved indexes, precise jump to UAssetGUI); **Process text locating** (read process memory / screen OCR); **AI text translation** (batch localization / single-string translation / models & prompts) |
| **Signature** | Read the EXE import table to list candidate host DLLs; generate a proxy DLL for an automatic or chosen host, deploy it and append launch arguments such as `-fileopenlog` so unsigned PAKs load; one-click uninstall/restore |
| **PAK** | Plain PAKs: unpack / pack with repak; IoStore: unpack `.utoc` / `.ucas` and repack to `.utoc / .ucas / .pak` with retoc; encrypted packages only need the AES key |
| **FMODEL** | Detect the FModel path, configure and quick-switch mapping / UE version, launch FModel with one click |
| **DUMP** | Detect and launch jmap_dumper: inject, collect UE reflection info and produce `.jmap` / `.usmap` |
| **Workflow** | The whole localization chain as clickable steps: UTOC localization flow (22 steps) and classic localization flow (5 steps) — detect AES → Dumper-7 usmap export → unpack UTOC → view in FModel → replace fonts → export / check locres → scan asset text → localize with UAssetGUI → build translation CSV → package locres / fonts → repack → deploy |

### Details

- **AI text translation**: supports CSV, JSON, text lists and localization export folders; editable translation style, import/export of a fixed glossary (terminology table), automatic placeholder and term checks, retry and resume; five model providers (DeepSeek / OpenAI / Anthropic / Gemini / Zhipu).
- **Visual progress**: long tasks such as scan exe, scan memory, memory dump, index rebuild, AI translation, KissE extract/write-back all show a progress bar, percentage, elapsed time and ETA.
- **Hotkeys** (remappable in Settings → Hotkeys): hold `Tab` for the tool wheel, double-tap `Tab` to return home, hold `~` for the current tool's sub-feature wheel, tap `Space` to start / hold 3 seconds to stop (anti-misclick).
- **Path history & drag-and-drop**: input fields show a dropdown of recent paths; files or folders can be dragged straight into the matching field.
- **Online update**: Settings → Version → Check for updates reads the latest GitHub Release installer directly and installs it silently; your settings, indexes and output are kept.

## Quick Start

1. Launch `TI UETOOLS.exe`.
2. **AES Keys**: drag the game folder into "Game folder" and press Start. Found keys are collected into the "AES KEY" drawer automatically and used by every other tool.
3. **PAK**: unpack (`.pak` with repak, `.utoc / .ucas` with retoc).
4. **Text**: locate text → AI translation → write back locres; for Blueprint text use "Assets → KissE" to extract and write back.
5. **PAK / Workflow**: repack; **Signature** generates the proxy DLL and deploys it.
6. Launch the game and verify.

## Data & Folders

| Location | Purpose |
|---|---|
| `TI UETOOLS.exe` | Main program (single file, bundled runtimes and tools) |
| `data\` | mapping files, AESKEY cache, text indexes `indexes\`, glossary, AI prompts |
| `output\` | default outputs of the tools (unpacked files, CSV, translations, …) |
| `cache\` | temporary cache (safe to clear) |
| `settings.json` | settings (created on change; delete to reset) |
| `workspace\` / `_P\` | workflow localization project folders |

## Built-in Tools & Open-source Credits

- [FModel](https://github.com/4sval/FModel) — PAK / IoStore asset browsing and export
- [UAssetGUI](https://github.com/atenfyr/UAssetGUI) / [UAssetAPI](https://github.com/atenfyr/UAssetAPI) — uasset viewing, editing and read/write library
- [repak](https://github.com/trumank/repak) — plain PAK unpacking and packing
- [retoc](https://github.com/trumank/retoc) — IoStore unpacking and packing
- [UnrealLocres](https://github.com/akintos/UnrealLocres) — locres ↔ CSV conversion
- [jmap](https://github.com/trumank/jmap) — jmap / usmap reflection maps
- [Dumper-7](https://github.com/Encryqed/Dumper-7) — UE reflection info collector
- [KissE / KismetEditor](https://github.com/SolicenTEAM/KismetEditor) — Blueprint bytecode text extraction and write-back
- [AESDumpster](https://github.com/GHFear/AESDumpster) — AES key scanning
- UnrealPak (Epic Games, shipped with Unreal Engine) and community tools/scripts such as LocCheck, LocUnion, LocMerge, STFinder, UEKeyHunter, raosig
- Runtimes and components including Node.js, Python, 7-Zip

## Known Limitations

- `retoc to-zen` only handles cooked Zen assets (`foo.uasset` + `foo.uexp` pairs); a lone `.uasset` is skipped with a notice.
- Unsigned PAKs rely on proxy-DLL injection through launch arguments; games with anti-cheat or custom launchers may block it.
- Key extraction covers a limited set of encryption schemes: non-standard magic numbers or double-encrypted packages need manual analysis.
- AI text translation requires your own model API key (enter it in the corresponding provider panel).

## Feedback

- Issues: <https://github.com/woqispace/TI-ToolBox/issues>
- Please include: version (Settings → Version), the raw command and error text from the panel output box, and reproduction steps.

## Disclaimer

This tool is meant for game and project files you own or are authorized to work with, for personal study, research and localization practice. You bear full responsibility for any consequences of modifying, packing or processing files with this tool; the program is provided "as is" with no warranty of completeness or data safety, and no liability for corrupted saves or restricted accounts.

This tool contains no third-party ownership claims; FModel, UAssetGUI, repak, retoc, jmap, Dumper-7, UnrealLocres, KissE, AESDumpster and others are developed by their respective authors who retain all rights. Read their license terms before use.

By using the tool you acknowledge and accept the above.
