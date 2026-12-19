/* TI UETOOLS — catalog 文案英文字典（V1.1.2 补全）
   覆盖 catalog.json 里模块名/子标题/说明、任务 nav/title/desc、参数 label/placeholder/default。
   加载后合并进 window.I18N 并立即重译。 */
(function () {
  if (!window.I18N || !window.I18N.extend) return;

  window.I18N.extend({
    /* ---- 主页 ---- */
    '欢迎 · 更新日志': 'Welcome · Changelog',
    '首页': 'Home page',
    '欢迎页：打字欢迎语、署名人、右下角更新日志。':
      'Home: typed welcome line, signature, changelog at bottom right.',
    '游戏目录': 'Game folder',

    /* ---- AES 提取 / keys ---- */
    'exe / 代码 / 内存 / 文本 / DPAPI': 'exe / code / memory / text / DPAPI',
    '挖 pak 密钥': 'Dig out pak keys',
    '提取 PAK 的 AES-256 密钥：支持扫描可执行文件、代码立即数、内存转储、文本与 DPAPI 缓存，命中后以 PAK 索引 SHA-1 校验。':
      "Extracts a PAK's AES-256 key from the executable, code immediates, memory dumps, text files or the DPAPI cache; hits are verified against the PAK index SHA-1.",
    '扫 exe': 'Scan exe',
    '以滑动窗口遍历 EXE 中的 32 字节常量，命中后以 PAK 索引 SHA-1 校验。':
      'Walks 32-byte constants in the EXE with a sliding window; hits are verified against the PAK index SHA-1.',
    '例如 0x1000 或 4096': 'e.g. 0x1000 or 4096',
    '留空 = 扫到文件尾': 'Empty = scan to end of file',
    '扫代码': 'Scan code',
    '反汇编提取 MOV / LEA 拼装的 32 字节常量，效率高于全文件扫描。':
      'Disassembles MOV / LEA sequences that build 32-byte constants; faster than a whole-file scan.',
    '最多几个候选': 'Max candidates',
    '默认 200': 'Default 200',
    '只看候选（按熵排，不验 pak）': 'Candidates only (by entropy, no pak check)',
    '扫描内存转储': 'Scan memory dump',
    '在进程内存转储中检索明文密钥；需先将转储放入工具目录的 mem\\。':
      'Searches process memory dumps for a plaintext key; put dumps into mem\\ under the tool folder first.',
    'dump 目录（空 = <游戏目录>\\mem）': 'Dump folder (empty = <game>\\mem)',
    '留空自动拼': 'Empty = auto',
    '快速模式（大步长）': 'Fast mode (large stride)',
    '扫描文本中的密钥': 'Scan keys in text',
    '在游戏目录的脚本、配置与文档中检索 64 位十六进制串，并以 PAK 索引校验。':
      'Searches scripts, configs and docs in the game folder for 64-hex strings and verifies them against the PAK index.',
    '扫描目录（空 = 游戏目录）': 'Scan folder (empty = game folder)',
    '留空就用上面的游戏目录': 'Empty = use the game folder above',
    '单文件上限（字节）': 'Per-file limit (bytes)',
    '默认 4 MiB': 'Default 4 MiB',
    '解密 DPAPI 缓存': 'Decrypt DPAPI cache',
    '调用 CryptUnprotectData 解密本地缓存的密钥；部分游戏以 DPAPI 保存。':
      'Calls CryptUnprotectData to decrypt locally cached keys; some games store them this way.',
    '缓存目录': 'Cache folder',
    '%LOCALAPPDATA%\\<游戏>\\': '%LOCALAPPDATA%\\<game>\\',
    '附加熵（可选）': 'Extra entropy (optional)',
    '例如 FallenDollRehost pak key v1': 'e.g. FallenDollRehost pak key v1',
    '校验指定密钥': 'Verify a given key',
    '以 64 位十六进制密钥解密 PAK 索引，SHA-1 匹配即有效。':
      'Decrypts the PAK index with a 64-hex key; a matching SHA-1 means it is valid.',
    'key（64 位 hex）': 'key (64-hex)',

    /* ---- 文本 ---- */
    'locres / 定位 / 字体': 'locres / locate / font',
    '文本回灌': 'Text round-trip',
    'locres 导出与回灌、资产内 FText 与裸串定位、字体替换。':
      'Export and re-import locres, locate FText and raw strings inside assets, and replace fonts.',
    '资产目录（解包后的 Content）': 'Asset folder (unpacked Content)',
    'locres 导出': 'Export locres',
    '导出 locres 为 CSV': 'Export locres as CSV',
    '将 .locres 解析为 key、source、target 三列，供翻译与回填。':
      'Parses .locres into key, source and target columns for translation and re-import.',
    '拖一个 .locres 进来': 'Drop a .locres here',
    '留空 = 同目录同名 .csv': 'Empty = same folder, same name .csv',
    '留空 = 设置中的默认输出目录': 'Empty = the default output folder in Settings',
    'locres 导入': 'Import locres',
    '回灌 CSV 至 locres': 'Import CSV back into locres',
    '以底包 locres 为基础写入 CSV 译文，CSV 中新增的 key 将作为新条目写入。':
      'Writes CSV translations onto the base locres; keys new in the CSV are appended as new entries.',
    '底包 locres': 'Base locres',
    '原始 .locres': 'Source .locres',
    '翻译 CSV': 'Translation CSV',
    '输出 locres': 'Output locres',
    '留空 = <底包名>_cn.locres': 'Empty = <base>_cn.locres',
    '资产生成 locres': 'Generate from assets',
    '由资产生成 locres': 'Generate locres from assets',
    '扫描 .uasset / .uexp / .umap 中的 FText，生成可用的 locres，可作为模板。':
      'Scans FText in .uasset / .uexp / .umap files and writes a usable locres that can serve as a template.',
    '例如 Content\\GameCode\\UI': 'e.g. Content\\GameCode\\UI',
    '留空 = 目录下 build.locres': 'Empty = build.locres in that folder',
    '模板 locres（可选）': 'Template locres (optional)',
    '留空 = 用内置头': 'Empty = built-in header',
    '文本定位': 'Locate text',
    '定位文本（区分 key 与裸串）': 'Locate text (key vs. raw string)',
    '扫描资产中的 FText：A 组含 key，可由 locres 覆盖；B 组为裸串，仅能修改 uexp。输出文件路径与偏移。':
      'Scans FText in assets: group A carries a key and can be overridden by locres; group B is a raw string that needs a uexp edit. Outputs file path and offset.',
    '留空 = 目录下 report.csv': 'Empty = report.csv in that folder',
    '字体转 ufont': 'Font to ufont',
    '字体转 .ufont': 'Convert font to .ufont',
    'UE4 的 .ufont 为裸字体字节，选择 ttf / otf 即可生成，输出文件名可自定义。':
      'A UE4 .ufont is raw font bytes; pick a ttf / otf and it is generated, with a custom output name.',
    '字体文件': 'Font file',
    '拖 .ttf / .otf 进来': 'Drop a .ttf / .otf here',
    '输出文件名': 'Output name',
    '留空 = 用字体名，自动补 .ufont': 'Empty = font name with .ufont appended',

    /* ---- 绕签名 ---- */
    '免签名': 'Signature-free',
    '生成代理 DLL，为游戏命令行追加 -fileopenlog 等参数，使未签名 PAK 可被加载。':
      'Builds a proxy DLL that appends -fileopenlog and similar switches to the game command line so unsigned PAKs load.',
    '游戏 Shipping 路径（.exe）': 'Game Shipping path (.exe)',
    '列出可劫持 DLL': 'List hijackable DLLs',
    '读取 EXE 导入表，按导出数量升序列出可用作代理宿主的系统 DLL。':
      'Reads the EXE import table and lists system DLLs usable as proxy hosts, fewest exports first.',
    '一键装': 'One-click',
    '一键生成并部署': 'Build and deploy in one click',
    '自动选择宿主，编译代理 DLL 并部署至 EXE 同级目录。':
      'Picks a host automatically, compiles the proxy DLL and deploys it next to the EXE.',
    '注入参数': 'Injected arguments',
    '记录引擎打开的 pak/sig/locres': 'Log pak/sig/locres the engine opens',
    '指定宿主': 'Pick host',
    '指定宿主生成': 'Build with a chosen host',
    '指定宿主 DLL 进行生成；勾选「部署」可直接写入 EXE 目录。':
      'Builds with the chosen host DLL; tick Deploy to write it into the EXE folder.',
    '宿主 DLL': 'Host DLL',
    '编译后直接部署': 'Deploy after build',
    '卸载并还原': 'Uninstall and restore',
    '删除代理 DLL，并还原已备份的原版 DLL。':
      'Removes the proxy DLL and restores the backed-up original.',
    '清理残留': 'Clean leftovers',
    '清理临时文件与残留': 'Clean temp files and leftovers',
    '删除 raosig 临时编译目录；指定游戏目录时一并清理已部署的代理 DLL。':
      "Deletes raosig's temp build folder; with a game folder given, deployed proxy DLLs are removed too.",

    /* ---- 解包 ---- */
    '拆 pak': 'Unpack pak',
    '普通 PAK 使用 repak 解包，IoStore（.utoc/.ucas）使用 retoc 解包；加密包需填写 AES 密钥。':
      'Plain PAKs unpack with repak; IoStore (.utoc/.ucas) unpacks with retoc; encrypted ones need an AES key.',
    '游戏目录（只用来找 pak，可留空）': 'Game folder (only used to find paks; optional)',
    '普通 PAK': 'Plain PAK',
    '使用 repak 解包：载入后显示头信息与文件清单，开始后按挂载点 ../../../ 释放到目标目录。':
      'Unpacks with repak: shows header and file list on load, then extracts under mount point ../../../ into the target folder.',
    '拖一个 .pak 进来': 'Drop a .pak here',
    '留空 = pak 同目录 <同名>_unpack': 'Empty = <name>_unpack next to the pak',
    '32 位 hex，加密包才需要': '32-hex; only needed for encrypted paks',
    '使用 retoc unpack 解包 .utoc（需同目录下的同名 .ucas）；加密容器需填写 AES 密钥。':
      'Unpacks .utoc with retoc unpack (a matching .ucas must sit beside it); encrypted containers need an AES key.',
    'UTOC 容器': 'UTOC container',
    '拖一个 .utoc 进来（同目录需有 .ucas）': 'Drop a .utoc here (.ucas must be alongside)',
    '留空 = 同目录 <同名>_unpack': 'Empty = <name>_unpack in the same folder',

    /* ---- 打包 ---- */
    'repak pack / 挂载点': 'repak pack / mount point',
    '重新打包': 'Repack',
    '普通 PAK 使用 repak 打包（V8B / V11），IoStore 使用 retoc to-zen 打包；加密包需填写 AES 密钥。':
      'Plain PAKs pack with repak (V8B / V11); IoStore packs with retoc to-zen; encrypted ones need an AES key.',
    '使用 repak 打包：输入目录的顶层即挂载点下的内容，默认前缀 ../../../。':
      "Packs with repak: the input folder's top level becomes the mount point content; default prefix ../../../.",
    '要打包的文件夹': 'Folder to pack',
    '留空 = 目录同级 <目录名>.pak': 'Empty = <folder name>.pak alongside',
    'Zlib / Oodle / 留空不压': 'Zlib / Oodle / empty = no compression',
    '使用 retoc to-zen 将已 cook 的目录打包为 .utoc / .ucas / .pak；引擎版本按 UE4_26、UE5_3 填写。':
      'Packs a cooked folder into .utoc / .ucas / .pak with retoc to-zen; set the engine version such as UE4_26 or UE5_3.',
    '要打包的文件夹（含 .uasset/.uexp/.ubulk）':
      'Folder to pack (with .uasset/.uexp/.ubulk)',
    '输出 UTOC': 'Output UTOC',
    '留空 = 目录同级 <目录名>.utoc': 'Empty = <folder name>.utoc alongside',
    '引擎版本': 'Engine version',
    '32 位 hex，要加密才填': '32-hex; fill in to encrypt',

    /* ---- 工具面板 ---- */
    '启动 UAssetGUI（v1.1.0），查看与导出 .uasset 资产及属性树；下方列出资产路径内的 UE 资产，并可直接查看 .locres 内容。':
      'Launches UAssetGUI (v1.1.0) to inspect and export .uasset assets and property trees; the list below shows UE assets under the asset path, and .locres contents can be viewed directly.',
    '启动 UAssetGUI': 'Launch UAssetGUI',
    '点击「开始」启动 UAssetGUI。': 'Press Start to launch UAssetGUI.',
    '启动 FModel，浏览 PAK / IoStore 容器，导出模型、贴图与数据表。':
      'Launches FModel to browse PAK / IoStore containers and export models, textures and data tables.',
    '启动 FModel': 'Launch FModel',
    '点击「开始」启动 FModel。': 'Press Start to launch FModel.',
    '启动 jmap_dumper，注入后采集 UE 反射信息，生成 .jmap / .usmap 映射。':
      'Launches jmap_dumper; after injection it collects UE reflection data and writes .jmap / .usmap mappings.',
    '启动 jmap_dumper': 'Launch jmap_dumper',
    '点击「开始」启动 jmap_dumper。': 'Press Start to launch jmap_dumper.',

    /* ---- 仓库 ---- */
    'GitHub · 一键装新工具': 'GitHub · install new tools',
    '装工具': 'Install tools',
    '后续从 GitHub 拉取工具清单，安装至 tools\\ 并自动生成入口。':
      'Fetches the tool list from GitHub, installs into tools\\ and creates entries automatically.',

    /* ---- UTOC 汉化流 ---- */
    'UTOC汉化流': 'UTOC localization flow',
    '拖游戏文件夹 · 自动识别并缓存 Shipping.exe / Paks': 'Drop game folder · detect and cache Shipping.exe / Paks',
    'IoStore 汉化': 'IoStore localization',
    '把游戏文件夹拖进来，自动识别 Shipping.exe 与 Paks 目录并缓存路径；按「AES 检测 → usmap 导出 → 解包 UTOC → 资产查看 → 替换字体 → 导出 locres → 扫描资产文本 → 查看 only_uexp TSV → UAssetGUI 汉化 → 生成翻译 CSV → 确认后封装 locres 到 _P → 封装字体和locres → 打包 UTOC」的顺序完成 IoStore 游戏汉化。':
      'Drop the game folder to detect Shipping.exe and the Paks folder and cache their paths, then localize IoStore games step by step: AES check → dump usmap → unpack UTOC → asset view → replace fonts → export locres → scan asset text → view only_uexp TSV → translate with UAssetGUI → build translation CSV → import locres into _P → pack fonts/locres into pak → repack UTOC.',
    '游戏文件夹（拖入后自动识别）': 'Game folder (auto detect on drop)',
    '① AES 检测': '① AES check',
    '检测 AES 加密并提取密钥': 'Detect AES encryption and extract the key',
    '检查 Paks 里的 .utoc / .pak 是否加密；未加密会直接提示「没有 AES 加密，无需填写」；加密时用 UEKeyHunter 扫描 Shipping.exe 找真正的 KEY，失败再尝试 AESDumpster，找到后自动收录到 AES KEY 抽屉。':
      'Checks whether the .utoc / .pak files under Paks are encrypted; if not, it reports that no AES key is needed. If encrypted, UEKeyHunter scans Shipping.exe for the real key, falls back to AESDumpster, and adds the found key to the AES KEY drawer automatically.',
    'Paks 目录': 'Paks folder',
    '留空会自动从游戏目录 / Shipping.exe 推断': 'Empty = infer from the game folder / Shipping.exe',
    '② usmap 导出': '② Dump usmap',
    '使用 Dumper-7 导出 usmap': 'Dump usmap with Dumper-7',
    '点「开始」后如果游戏没在运行，会自动启动 Shipping.exe，等待指定秒数再注入；如果 C:\\Dumper-7 里已有该游戏、且比游戏 exe 新的映射，会直接复用到 tools\\Mappings，不启动、不注入、不会让游戏崩溃。勾选「强制重新注入」可忽略已有映射，重新启动游戏并注入 Dumper-7，生成后收录为 游戏名_版本号.usmap。注入有可能导致游戏崩溃，请先保存进度。':
      'If the game is not running, clicking Start launches Shipping.exe automatically, waits the given seconds, then injects. If a mapping for this game exists under C:\\Dumper-7 and is newer than the game exe, it is copied to tools\\Mappings without launching or injecting (no crash risk). Enable Force re-inject to ignore the existing mapping, launch the game and inject Dumper-7; the result is saved as GameName_Version.usmap. Injection may crash the game, so save your progress first.',
    'Shipping.exe 路径': 'Shipping.exe path',
    '自动填入上面识别到的 Shipping.exe': 'Auto-filled with the detected Shipping.exe',
    '启动后等待（秒）': 'Wait after launch (seconds)',
    '默认 15': 'Default 15',
    '强制重新注入（忽略已有映射）': 'Force re-inject (ignore existing mapping)',
    '④ 资产查看': '④ Asset view',
    '资产查看（打开 FModel）': 'Asset view (open FModel)',
    '点「开始」打开 tools\\FModel，FModel 窗口底部会覆盖一条蓝色加载提示「正在加载 pak… 已等待 N 秒」，切换回 FModel 时可见；工具箱输出和 FModel 标题栏也会同步显示计时，完成后提示自动消失并恢复原来的状态栏。首次加载 2GB 的 ucas 通常需要 1-2 分钟。进入本页会自动把 FModel 的游戏目录指向正确的 Content\\Paks 上一级（例如 J:\\Goregasm\\Goregasm），并把已找到的 AES 和当前游戏的 usmap（本地映射文件）写入该游戏的 FModel 配置；如果 FModel 已经打开，请先关闭再点开始，否则配置不生效。页面顶部会显示当前游戏的 usmap 路径和 AES 状态：无AES加密、有AES但未找到AES，或已找到的 AES KEY（可复制）。没有 usmap 会提示先执行「② usmap 导出」。':
      'Click Start to open tools\\FModel. A blue loading strip covers the bottom of the FModel window ("Loading pak… N seconds elapsed") and is visible when FModel is in front; the TI UETOOLS output and FModel title bar show the same timer, and the strip disappears when loading finishes. The first load of a 2 GB ucas usually takes 1-2 minutes. Opening this page points FModel at the correct game folder (the parent of Content\\Paks, e.g. J:\\Goregasm\\Goregasm) and writes the detected AES key; if FModel is already open, close it before clicking Start so the settings take effect. The panel shows the usmap path and AES status: no AES encryption, encrypted but AES not found, or the AES key found (copyable). If no usmap is found it reminds you to run "② Dump usmap".',
    '自动填入拖入的游戏文件夹': 'Auto-filled with the dropped game folder',
    '自动填入检测到的 AES KEY': 'Auto-filled with the detected AES key',
    '③ 解包 UTOC': '③ Unpack UTOC',
    '解包 UTOC 为 legacy 资产': 'Unpack UTOC to legacy assets',
    '使用 retoc to-legacy 把 .utoc / Paks 目录转成 legacy 资产，并在同级创建 _P 打包目录（只创建、不复制解包文件，只放要覆盖的字体 / locres / 资产）；加密容器需填写 AES 密钥，引擎版本留空则自动识别。':
      'Uses retoc to-legacy to convert .utoc files or the Paks folder into legacy assets, and creates the _P packing folder next to it (created only, no unpacked files copied; put only fonts / locres / modified assets there). Fill in the AES key for encrypted containers; leave the engine version empty to auto detect.',
    'Paks 目录 / .utoc 所在目录': 'Paks folder / folder containing .utoc',
    '拖入目录，或留空使用上面探测到的 Paks': 'Drop a folder, or leave empty to use the detected Paks',
    '解包目录': 'Unpack folder',
    '原始解包目录': 'Raw unpack folder',
    '留空 = 工具箱目录\\workspace\\游戏文件夹名': 'Empty = TI UETOOLS folder\\workspace\\game folder name',
    '打包工作目录（_P）': 'Packing work folder (_P)',
    '留空 = 原始解包目录_P；只创建，不复制解包文件': 'Empty = raw unpack folder_P; created only, unpacked files are not copied',
    '引擎版本（可选）': 'Engine version (optional)',
    '留空自动识别，例如 UE4_26': 'Empty = auto detect, e.g. UE4_26',
    '⑤ 替换字体': '⑤ Replace fonts',
    '替换字体': 'Replace fonts',
    '请使用 FModel 找到 pak 包下 ttf/ufont 的路径，并把路径粘贴在 FMODEL 字体路径里。工具箱会自动在打包工作目录里创建对应的字体文件。默认字体为 tools\\FONT\\xiawuxiheixinban.ttf，也可以拖入自己的字体。':
      'Use FModel to find the ttf/ufont paths inside the pak, then paste them into the FModel font paths field. TI UETOOLS creates the corresponding font files in the packing work folder automatically. Defaults to tools\\FONT\\xiawuxiheixinban.ttf, or drop your own font.',
    '解包后的工作目录': 'Unpacked work folder',
    '默认 = workspace\\游戏文件夹名_P': 'Default = workspace\\game folder name_P',
    'FModel 字体路径（每行一个）': 'FModel font paths (one per line)',
    '直接粘贴多行，每行一个路径，例如：\nEngine/Content/Slate/Fonts/Roboto-Regular.ufont\nEngine/Content/Slate/Fonts/Roboto-Bold.ttf': 'Paste multiple lines, one path per line, e.g.\nEngine/Content/Slate/Fonts/Roboto-Regular.ufont\nEngine/Content/Slate/Fonts/Roboto-Bold.ttf',
    '替换字体（ttf/otf）': 'Replacement font (ttf/otf)',
    '拖入字体，留空 = tools\\FONT\\xiawuxiheixinban.ttf': 'Drop a font; empty = tools\\FONT\\xiawuxiheixinban.ttf',
    '⑥ 导出 locres': '⑥ Export locres',
    '检测并导出 locres': 'Detect and export locres',
    '默认递归扫描原始解包目录 workspace\\游戏名\\游戏名，找到 .locres 就逐个导出为 output\\locres_csv\\utoc_....csv；没有就提示本游戏没有 locres，并建议用第7步扫描资产文本。勾选「没有 locres 时自动创建」会在 _P 里创建 Content\\Localization\\游戏名\\en\\Game.locres。':
      'Recursively scans the original unpacked folder workspace\\GameName\\GameName and exports each .locres to output\\locres_csv\\utoc_....csv; if none are found it reports that the game has no locres and suggests step 7 (scan asset text). Enable "auto-create if no locres" to create Content\\Localization\\GameName\\en\\Game.locres under _P.',
    '原始解包目录': 'Original unpacked folder',
    '留空 = workspace\\游戏名\\游戏名': 'Empty = workspace\\GameName\\GameName',
    '没有 locres 时自动创建（在 _P 里）': 'Auto-create if no locres (under _P)',
    'CSV 输出目录': 'CSV output folder',
    '留空 = output\\locres_csv': 'Empty = output\\locres_csv',
    '⑦ 扫描资产文本': '⑦ Scan asset text',
    '扫描资产文本（FText / 裸串）': 'Scan asset text (FText / raw strings)',
    '扫描原始解包目录（如果当前填的是 _P，会自动改回原始目录）：复用 STFinder 输出组合/带key/裸文本报告；把含「只能改 uexp」裸文本的原始 .uasset/.uexp/.umap 复制到打包工作目录 _P（已存在的不覆盖），并生成 output\\游戏名_only_uexp_AssetGui.tsv（text + _P 里的资产路径）。TSV 路径会打印在输出里；下一步可打开 UAssetGUI 汉化，或打开 TSV 所在目录。':
      'Scans the original unpacked folder (if _P is passed, it automatically switches back to the original): reuses STFinder to write the combined/keyed/bare reports, copies original .uasset/.uexp/.umap files containing uexp-only raw strings into the packing folder _P (existing files are not overwritten), and writes output\\GameName_only_uexp_AssetGui.tsv (text + asset path under _P). The TSV path is printed; the next steps open UAssetGUI or the TSV folder.',
    '⑧ UAssetGUI 汉化': '⑧ Translate with UAssetGUI',
    '打开 UAssetGUI 汉化 only_uexp 资产': 'Open UAssetGUI for only_uexp assets',
    '打开 tools\\UAssetGUI\\UAssetGUI.exe（按工具箱相对位置定位），并自动载入第7步整理出的 .umap（优先）或 .uasset；即使还没生成 TSV/umap，也会直接打开 UAssetGUI。按 output\\游戏名_only_uexp_AssetGui.tsv 对照修改文本，保存后再继续回灌/打包。UAssetGUI 使用 tools\\UAssetGUI\\Data 便携缓存，不再使用 C 盘缓存。':
      'Opens tools\\UAssetGUI\\UAssetGUI.exe (resolved relative to TI UETOOLS) and loads the .umap (preferred) or .uasset prepared by step 7; it still opens UAssetGUI even if no TSV/usmap has been generated. Use output\\GameName_only_uexp_AssetGui.tsv as the translation reference, save, then continue with merge/repack. UAssetGUI uses the portable cache at tools\\UAssetGUI\\Data and no longer uses the C: drive cache.',
    '⑨ 打开 only_uexp TSV': '⑨ Open only_uexp TSV',
    '打开 only_uexp TSV 所在目录': 'Open the only_uexp TSV folder',
    '在资源管理器里定位第7步生成的 output\\游戏名_only_uexp_AssetGui.tsv，便于查看要改的文本和对应资产路径。':
      'Opens Explorer at output\\GameName_only_uexp_AssetGui.tsv so you can review the texts and their asset paths.',
    '所扫描资产目录': 'Scanned asset folder',
    '留空 = output\\utoc_text_scan.csv': 'Empty = output\\utoc_text_scan.csv',
    '⑩ 回灌 locres': '⑩ Merge locres',
    '⑩ 生成翻译 CSV': '⑩ Build translation CSV',
    '生成 UnrealLocres 可导入的翻译 CSV': 'Build a translation CSV importable by UnrealLocres',
    '读取第⑦步带 key 报告里的资产，把有 key 的 FText 生成/合并成 output\\游戏名_locres_translate.csv（key,source,target，UTF-8 BOM，target 留空待翻译），重复运行保留已翻译的 target。路径会打印为 TRANSLATE_CSV，可用「打开翻译 CSV」在资源管理器定位；翻译完成后执行下一步「⑩ 封装 locres 到 _P」。':
      'Reads the keyed assets from step 7 and builds/merges output\\GameName_locres_translate.csv (key,source,target, UTF-8 BOM, empty target to translate); reruns keep existing targets. The path is printed as TRANSLATE_CSV and can be located with "Open translation CSV". After translating, run "⑩ Import locres into _P".',
    '留空 = output\\游戏名_locres_translate.csv': 'Empty = output\\GameName_locres_translate.csv',
    '语言目录': 'Language folder',
    '打开翻译 CSV': 'Open translation CSV',
    '打开 locres 翻译 CSV 所在目录': 'Open the locres translation CSV folder',
    '在资源管理器里定位第⑩步生成的 output\\游戏名_locres_translate.csv；翻译完成后执行「⑩ 封装 locres 到 _P」。':
      'Opens Explorer at output\\GameName_locres_translate.csv from step ⑩; after translating, run "⑩ Import locres into _P".',
    '⑩ 封装 locres 到 _P': '⑩ Import locres into _P',
    'CSV 已翻译完毕：封装 locres 到 _P': 'CSV translated: import locres into _P',
    '确认翻译 CSV 已翻译完成后执行：先用 LocCheck 生成底包（所有 key 都在，空译文用原文兜底），再用 tools\\UnrealLocres 导入 target，写到 _P\\游戏\\Content\\Localization\\游戏\\<语言>\\Game.locres。默认读取 output\\游戏名_locres_translate.csv。':
      'Run after the translation CSV is done: builds a base with LocCheck (all keys included, empty targets fall back to source), imports the targets with tools\\UnrealLocres, and writes _P\\Game\\Content\\Localization\\Game\\<lang>\\Game.locres. Reads output\\GameName_locres_translate.csv by default.',
    '翻译 CSV': 'Translation CSV',
    '⑪ 封装字体和locres': '⑪ Pack fonts and locres',
    '封装字体与 locres 为 patch pak': 'Pack fonts and locres into a patch pak',
    '先在 _P 根目录生成 createPakFileList.txt（字体 .ufont/.ttf/.otf 与 .locres 的索引，UnrealPak 响应文件格式，路径打印为 PAKLIST），再用 tools\\UnrealPak\\UnrealPak.exe 封装成 <游戏名>_Chinese_Font_P.pak，输出到游戏 Content\\Paks。请先执行本步，再执行下一步「⑫ 打包 UTOC」。':
      'Writes createPakFileList.txt in _P (an UnrealPak response list of .ufont/.ttf/.otf and .locres, printed as PAKLIST), then packs them with tools\\UnrealPak\\UnrealPak.exe into <GameName>_Chinese_Font_P.pak under the game Content\\Paks. Run this before "⑫ Repack UTOC".',
    '资产目录（_P）': 'Asset folder (_P)',
    '留空 = 解包目录_P；自动带入第③步保存的目录': 'Empty = unpacked _P; prefilled from step ③',
    '压缩 pak（-compress）': 'Compress pak (-compress)',
    '⑫ 打包 UTOC': '⑫ Repack UTOC',
    '清理 workspace': 'Clean workspace',
    '清理 workspace 文件夹': 'Clean workspace folders',
    '列出 workspace 第一层文件夹（带占用大小），可多选；点「删除所选」后会再次确认。只删除选中的第一层文件夹，不影响游戏安装目录。':
      'Lists the top-level folders in workspace (with their sizes) for multi-select; "Delete selected" asks for confirmation first. Only the selected top-level folders are removed, never the game install folder.',
    '打包回 UTOC（输出到游戏 Paks）': 'Repack to UTOC (into game Paks)',
    '使用 retoc to-zen 把回灌后的资产目录重新打包为 .utoc / .ucas；固定输出到游戏文件夹的 Content\\Paks（自动识别或手填），文件名 <游戏名>_Chinese_P（如 Goregasm_Chinese_P.utoc / .ucas，同名 .pak 为占位）。字体/locres 由第⑪步单独生成 <游戏名>_Chinese_Font_P.pak。引擎版本留空时按 FModel 自动识别。':
      'Uses retoc to-zen to repack the merged folder into .utoc / .ucas; always writes into the game Content\\Paks (auto-detected or manual) as <GameName>_Chinese_P (e.g. Goregasm_Chinese_P.utoc / .ucas, with a placeholder .pak). Fonts/locres are packed separately by step ⑪ as <GameName>_Chinese_Font_P.pak. The engine version is auto-detected from FModel when empty.',
    '资产目录（已回灌）': 'Asset folder (merged)',
    '解包并替换 locres 后的目录（_P）': 'Folder after unpacking and replacing locres (_P)',
    '游戏 Paks 目录': 'Game Paks folder',
    '留空 = 自动识别 FModel / 当前游戏的 Content\\Paks': 'Empty = auto-detect the game Content\\Paks from FModel',
    '留空 = 自动识别（如 UE5_5、UE4_26）': 'Empty = auto-detect (e.g. UE5_5, UE4_26)',
    '引擎版本': 'Engine version'
  });

  window.I18N.retranslate();
})();
/* --- extended UI copy --- */
if (window.I18N && window.I18N.extend) {
  window.I18N.extend({
    "AES Key 提取": "AES Key Extraction",
    "LOCRES 查看：选中 .locres 即可查看 key / source / target 三列与条目总数": "LOCRES viewer: pick a .locres to inspect the key / source / target columns and the total entry count",
    "Mappings 文件夹：设置里指定一个目录，UAssetGUI 与 FModel 面板可快速切换其中的 .usmap（含子目录，最多 3 层）": "Mappings folder: point Settings at one directory, then the UAssetGUI and FModel panels can switch between its .usmap files (subfolders included, up to 3 levels)",
    "Mod 制作：资源解包核查、贴图与文本替换、重新打包与加载验证": "Mod making: inspect unpacked assets, swap textures and text, repack and verify by loading",
    "locres 汉化": "locres localization",
    "pak 解包 / 打包": "pak unpack / pack",
    "使用": "Usage",
    "使用即表示已阅读并同意上述条款；如不同意，请立即停止使用并删除本程序。": "Using this tool means you have read and accepted the terms above; if you disagree, stop using it and delete the program.",
    "使用本工具修改、打包、注入或以其他方式处理文件所产生的全部后果，由使用者自行承担。": "You are solely responsible for every consequence of modifying, packing, injecting or otherwise processing files with this tool.",
    "刷新列表": "Refresh list",
    "加载中…": "Loading…",
    "卸载": "Uninstall",
    "可直接 Ctrl+V 粘贴路径，或点「查找目录」手动选择": "Paste a path with Ctrl+V, or click Browse to pick one",
    "后续从 GitHub 拉取工具清单，安装至 tools\\ 并自动生成入口。": "Tool catalogs will be pulled from GitHub, installed into tools\\ with entries generated automatically.",
    "在进程内存转储中检索明文密钥；需先将转储放入工具目录的 mem\\。": "Searches a process memory dump for plaintext keys; put the dump into mem\\ under the tool folder first.",
    "填写仓库后可用于检查更新与下载新版本；留空则只做本地版本展示。支持 owner/repo 或完整地址。": "With a repository filled in, update checks and downloads work; leave it empty to show the local version only. Accepts owner/repo or a full URL.",
    "子目录，后续通过仓库安装的工具同样安装至此。": "subfolder; tools installed from the repository land here too.",
    "工具箱根目录。全部内置工具与运行依赖位于其下的": "TI UETOOLS root. All bundled tools and runtime dependencies live in the",
    "字体替换": "Font replacement",
    "展开 AES KEY": "Expand AES KEY",
    "工具箱": "TI UETOOLS",
    "打开 AESKEY.txt": "Open AESKEY.txt",
    "打开更新日志": "Open changelog",
    "扫描代码立即数": "Scan code immediates",
    "扫描可执行文件": "Scan executable",
    "文案规范：每个功能的标题与说明统一为「做什么 + 关键参数与产物」的表述": "Wording: every feature title and description follows the same \"what it does + key parameters + outputs\" pattern",
    "新版本可用": "New version available",
    "最大化": "Maximize",
    "最小化": "Minimize",
    "本地化流程：文本抽取 → 翻译 → locres 重建 → 补丁 pak 打包 → 未签名包加载验证": "Localization flow: extract text → translate → rebuild locres → build patch pak → verify unsigned pak loading",
    "本工具仅提供调用与整合能力，不包含也不主张任何第三方工具的所有权。FModel、UAssetGUI、repak、retoc、jmap_dumper、Dumper-7、UnrealLocres 等均由各自作者开发并保留全部权利，其版权与许可归属原作者；使用前请自行阅读并遵守对应项目的许可条款。": "This tool only provides calling and integration. It does not contain or claim ownership of any third-party tool. FModel, UAssetGUI, repak, retoc, jmap_dumper, Dumper-7 and UnrealLocres are developed by their respective authors, who retain all rights; read and follow each project's license before use.",
    "本工具仅用于个人学习与研究，面向本人持有合法授权的游戏或工程文件。": "This tool is for personal study and research only, on games or project files you are legally authorized to use.",
    "查看": "View",
    "界面统一：深浅两套主题均为黑白配色，输入框、下拉、复选框与状态徽标采用同一套尺寸与描边": "Consistent UI: both dark and light themes are monochrome, and inputs, selects, checkboxes and status badges share one sizing and stroke set",
    "程序按「现状」提供，不对功能完整性、数据安全或由此导致的存档损坏、封号等损失作任何担保。": "The program is provided as-is, with no warranty for completeness, data safety, save corruption or account bans.",
    "请勿将本工具用于商业分发、破解传播或任何侵犯他人著作权、违反当地法律法规的行为。": "Do not use this tool for commercial distribution, piracy, or any act that infringes copyright or breaks local law.",
    "资产目录": "Asset folder",
    "资产路径": "Asset path",
    "资产路径：资产查看内直接填写解包后的 Content 目录，下方列出其中的 uasset / umap / uexp 并给出计数": "Asset path: fill in the unpacked Content directory on the Assets panel; uasset / umap / uexp files are listed below with counts",
    "路径历史：游戏目录 / 资产目录 / 资产路径输入框记录用过的路径，可从下拉中直接选回": "Path history: the game, asset folder and asset path inputs remember past paths, pick one straight from the dropdown",
    "输出": "Output",
    "选择 .locres": "Pick .locres",
    "选择一个 .locres 文件": "Pick a .locres file",
    "面向 UE4/UE5 工程的资源与本地化处理工具集。单文件可执行，内置密钥提取、pak 编解码、locres 本地化、文本定位、字体替换与签名绕过能力。": "A resource and localization toolkit for UE4/UE5 projects. One executable with key extraction, pak codec, locres localization, text locating, font replacement and signature bypass.",
  });
}
/* --- remaining UI copy --- */
if (window.I18N && window.I18N.extend) {
  window.I18N.extend({
    "UAssetGUI 与 FModel 面板的映射下拉列表将从该目录（含子目录，最多 3 层）检索 .usmap 文件。": "The mapping dropdowns in the UAssetGUI and FModel panels read .usmap files from this folder (subfolders included, up to 3 levels).",
    "dump 目录（空 = <游戏目录>\\mem）": "Dump folder (empty = <game folder>\\mem)",
    "ghp_… 仅用于提高接口配额 / 访问私有仓库": "ghp_… only raises the API rate limit / accesses private repositories",
    "locres 文件": "locres file",
    "后续从 GitHub 拉取工具清单，安装至 tools\\ 并自动生成入口。": "Tool catalogs will be pulled from GitHub, installed into tools\\ with entries generated automatically.",
    "在进程内存转储中检索明文密钥；需先将转储放入工具目录的 mem\\。": "Searches a process memory dump for plaintext keys; put the dump into mem\\ under the tool folder first.",
  });
}
if (window.I18N && window.I18N.extend) {
  window.I18N.extend({
    "TI工具箱": "TI UETOOLS",
  });
}

/* V1.5.0 about pane / descriptions (2026-12-18) */
if (window.I18N && window.I18N.extend) {
  window.I18N.extend({
    "TI 工具箱 · UE4/UE5 工具集": "TI UETOOLS · UE4/UE5 Toolkit",
    "一个把 UE4/UE5 资源处理与汉化流程收进单窗口的桌面工具箱：找 pak 密钥、解包、文本定位、AI 文本翻译、locres / 蓝图文本汉化、重打包、绕签名，一条链路做完。单文件绿色程序，双击即用。": "A desktop toolbox that puts the whole UE4/UE5 asset & localization chain in one window: pak key recovery, unpacking, text locating, AI text translation, locres / blueprint text localization, repacking and signature bypass. One portable executable, double-click to run.",
    "包含的工具": "Included tools",
    "资产：UAssetGUI 浏览 / 导出 .uasset 与属性树、JSON ⇄ uasset 转换、KissE 抽取与回写蓝图文本；列出资产路径内的 UE 资产与 .locres 查看。": "Assets: browse / export .uasset & property trees with UAssetGUI, JSON ⇄ uasset conversion, KissE blueprint text extract / write-back; lists UE assets under the asset folder and views .locres.",
    "AES 提取：EXE / 代码 / 内存 / 文本 / DPAPI 五路挖 pak 密钥，命中后用 PAK 索引 SHA-1 校验。": "AES keys: recover pak keys from EXE, code, memory, text and DPAPI, verified against the PAK index SHA-1.",
    "文本：文本locres（导出 / 导入 / 生成 / PAK locres 检查）、字体转 ufont、本地文本定位（目录或 PAK 建索引、离线查、精准定位、一键跳转 UAssetGUI）、进程文本定位（内存抓取 + 画面 OCR）、AI 文本翻译（单串 / 批量 / 翻译对照库 / 提示词）。": "Text: textlocres (export / import / build / PAK locres check), font → ufont, local text locating (index from folder or PAK, offline lookup, pin, jump to UAssetGUI), process text locating (memory capture + screen OCR), AI text translation (single / batch / glossary / prompts).",
    "绕签名：生成代理 DLL，给引擎追加 -fileopenlog 等启动参数，让未签名 pak 可被加载；可一键卸载。": "Signature bypass: build a proxy DLL that appends -fileopenlog and friends so unsigned paks load; uninstall in one click.",
    "PAK：普通 pak 用 repak、IoStore（.utoc / .ucas）用 retoc，解包 / 打包两条通道。": "PAK: repak for plain paks, retoc for IoStore (.utoc / .ucas) — both unpack and pack.",
    "FMODEL：启动 FModel 浏览 PAK / IoStore 容器，导出模型、贴图与数据表；支持快速换 mapping 与 UE 版本。": "FMODEL: launch FModel to browse PAK / IoStore containers and export models, textures and data tables; quick mapping and UE version switch.",
    "DUMP：启动 jmap_dumper，注入后采集 UE 反射信息，生成 .jmap / .usmap 映射。": "DUMP: launch jmap_dumper, inject and collect UE reflection data into .jmap / .usmap.",
    "工作流：UTOC 汉化流与普通 PAK 汉化流两条流水线，把解包、译表、合包、字体、部署串起来。": "Workflow: two localization pipelines (UTOC and plain PAK) covering unpack, translate, merge, fonts and deploy.",
    "待完善": "To be improved",
    "工具开发者": "Tool Developers",
    "感谢以下开源工具的开发者与所有贡献者（附原项目 GitHub 链接）：": "Thanks to the developers and contributors of these open-source tools (links to the original GitHub projects):",
    "UnrealPak（Epic Games，Unreal Engine 自带）等引擎工具；工具箱内的 LocCheck、LocUnion、LocMerge、STFinder、UEKeyHunter、raosig 等脚本由本工具箱自行开发。": "UnrealPak (Epic Games, shipped with Unreal Engine). LocCheck, LocUnion, LocMerge, STFinder, UEKeyHunter and raosig are developed in-house by this toolbox.",
    "本工具仅提供调用与整合能力，不包含也不主张任何第三方工具的所有权；版权与许可归各自原作者所有，使用前请阅读对应项目的许可条款。": "This toolbox only calls and integrates third-party tools and claims no ownership of them; copyrights and licenses remain with their authors.",
    "资产页：UAssetGUI 浏览/导出 .uasset 与属性树、JSON ⇄ uasset 转换、KissE 抽取/回写蓝图文本；下方列出资产目录内的 UE 资产并可直接查看 .locres。": "Assets: UAssetGUI view/export of .uasset and property trees, JSON ⇄ uasset conversion, KissE blueprint text extract/write-back; lists UE assets in the asset folder and views .locres.",
    "文本工具集：文本locres 导出/导入/生成/检查、字体转 ufont、本地/进程文本定位、AI 文本翻译（批量/单串/对照库/提示词）。": "Text toolkit: textlocres export/import/build/check, font → ufont, local & process text locating, AI text translation (batch/single/glossary/prompts).",
    "两条汉化流水线：UTOC 汉化流与普通 PAK 汉化流；解包 → 译表 → 回灌 → 打包 → 部署。": "Two localization pipelines — UTOC and plain PAK: unpack → translate → apply → pack → deploy.",
  });
}
