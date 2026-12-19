/* TI UETOOLS — 补齐遗漏文案的英文字典（V1.1.2）
   与 i18n.catalog.js 同样的做法：键是完整中文原文，I18N.extend 合并后立即重译。
   覆盖：DUMP / 资产查看 / LOCRES / 侧栏副标题 / 语言按钮 等此前漏翻的界面文案。 */
(function () {
  if (!window.I18N || !window.I18N.extend) return;

  window.I18N.extend({
  '放大': 'Zoom',
  '还原': 'Restore',
  '回到底部': 'Jump to bottom',
    /* ---- DUMP 面板 ---- */
    'Dumper-7.dll 路径': 'Dumper-7.dll path',
    'jmap_dumper 路径（备用）': 'jmap_dumper path (fallback)',
    '留空 = 工具自己的默认位置': 'Empty = the tool default location',
    '注入前等待（秒）': 'Wait before injecting (s)',
    '0 = 选完立刻注入': '0 = inject right after selection',
    '目标进程': 'Target process',
    '点「刷新」列出进程': 'Click Refresh to list processes',
    '注入 DLL': 'Inject DLL',
    '启动 Dumper': 'Launch Dumper',
    '快速换 mapping': 'Quick mapping',
    '（未选 .usmap）': '(no .usmap selected)',

    /* ---- 顶部输出条 / 资产查看 JSON⇄uasset ---- */
    '输出路径': 'Output path',
    '映射路径': 'Mapping folder',
    '读取 FModel': 'Read from FModel',
    'JSON ⇄ uasset': 'JSON ⇄ uasset',
  '资产浏览': 'Browse assets',
    '输出到': 'Write to',
    '转换': 'Convert',
    '导出 JSON': 'Export JSON',
    '生成 uasset': 'Build uasset',
    '留空 = 与源文件同目录、同名换后缀': 'Empty = same folder as the source, suffix swapped',
    '源文件：.json 或 .uasset（也可直接把文件拖进窗口）': 'Source: .json or .uasset (you can also drop the file on the window)',
    '先选一个源文件': 'Pick a source file first',
    '正在导出 JSON…': 'Exporting JSON…',
    '正在生成 uasset…': 'Building uasset…',
    '已导出 JSON': 'JSON exported',
    '已生成 uasset': 'uasset written',
    '转换失败': 'Conversion failed',
    '就绪': 'Ready',

    /* ---- 侧栏 / 模块副标题 ---- */
    ' · 开发中': ' · WIP',
    'v0.1 · 开发中': 'v0.1 · WIP',

    /* ---- 工具路径面板 ---- */
    'UAssetGUI 路径': 'UAssetGUI path',
    'FModel 路径': 'FModel path',
    'Mapping（.usmap）': 'Mapping (.usmap)',
    '例如 D:\\Tools\\UAssetGUI\\UAssetGUI.exe': 'e.g. D:\\Tools\\UAssetGUI\\UAssetGUI.exe',
    '例如 D:\\Tools\\FModel\\FModel.exe': 'e.g. D:\\Tools\\FModel\\FModel.exe',
    '例如 D:\\Tools\\Dumper-7\\Dumper-7.dll': 'e.g. D:\\Tools\\Dumper-7\\Dumper-7.dll',
    '例如 …\\jmap_dumper.exe': 'e.g. …\\jmap_dumper.exe',
    '选填；UAssetGUI 打开映射时要用': 'Optional; used when UAssetGUI opens the mapping',
    '手动指定 FModel 用的 .usmap': 'Pick the .usmap used by FModel',
    '开发中 · 先走 UE4 通道': 'WIP · UE4 channel only for now',
    '这个工具还在路上。': 'This tool is still on the way.',
    '状态': 'Status', '可用': 'Ready', '已设置': 'Set',
    '解析失败': 'Parse failed', '未标注': 'Unlabelled',

    /* ---- 资产查看 / LOCRES ---- */
    '可直接 Ctrl+V 粘贴路径': 'Paste a path with Ctrl+V',
    '在上方填写或选择「资产路径」（解包后的 Content 目录）。':
      'Fill in or pick the asset folder above (the unpacked Content directory).',
    '该路径下没有 .uasset / .umap / .uexp。':
      'No .uasset / .umap / .uexp under that path.',
    '正在读取…': 'Reading…', '正在解析…': 'Parsing…',
    '读取失败': 'Read failed', '读取失败：': 'Read failed: ',
    '该文件没有条目。': 'This file has no entries.',
    '选择一个 .locres 文件，选中或拖进来就会自动解析。': 'Pick or drop a .locres file and it parses automatically.',

    /* ---- 更新日志卡片 ---- */
    '（还没有更新日志，写 changelog.md 放在 exe 旁边即可）':
      '(No changelog yet — put changelog.md next to the exe.)',

    /* ---- 顶部与语言 ---- */
    '更新计划': 'Update plan',
    '简体中文': 'Chinese',
    '放一堆 .usmap 的目录，例如 D:\\Mappings':
      'A folder full of .usmap files, e.g. D:\\Mappings',
    '支持我': 'Support me',

    /* ---- catalog.json 里未覆盖的说明 ---- */
    'dump 目录（空 = <游戏目录>\\mem）': 'Dump folder (empty = <game>\\mem)',
    '例如 Content\\GameCode\\UI': 'e.g. Content\\GameCode\\UI',
    '后续从 GitHub 拉取工具清单，安装至 tools\\ 并自动生成入口。':
      'Will pull the tool list from GitHub later, install into tools\\ and create entries automatically.',
    '在进程内存转储中检索明文密钥；需先将转储放入工具目录的 mem\\。':
      'Searches a process memory dump for plaintext keys; put the dump into mem\\ of the tool folder first.'
  });
})();

/* ROUND 41: leftover English coverage (version hint, repo module, server error prefixes) */
I18N.extend({
  "默认指向官方仓库，留空也用它；检查更新与下载新版本都走这里。支持 owner/repo 或完整地址。": "Points at the official repo by default; leave it empty to use that. Both the update check and the download go through here. owner/repo or a full URL works.",
  "这个模块还在路上，先用 01 吧。": "This module is still on the way — use 01 for now.",
  "目录不存在": "Folder not found",
  "读取失败": "Read failed",
  "解析失败": "Parse failed",
  "未知错误": "Unknown error",
  "PAK": "PAK",
  "普通 PAK · 解包": "Plain PAK · unpack",
  "普通 PAK · 打包": "Plain PAK · pack",
  "IoStore · 解包": "IoStore · unpack",
  "IoStore · 打包": "IoStore · pack",
  "解包与打包": "unpack & pack",
  "普通 PAK 走 repak、IoStore（.utoc/.ucas）走 retoc；解包和打包都收在这一栏，上面四个子页分别对应两种容器的两个方向。加密包需填写 AES 密钥。": "Plain PAK uses repak, IoStore (.utoc/.ucas) uses retoc; both directions live here, with the four sub-tabs above covering each container. Encrypted packs need an AES key.",
  "快捷键": "Hotkeys",
  "工具轮盘（长按）": "Tool wheel (hold)",
  "返回主页（双击）": "Return home (double-tap)",
  "子功能轮盘（长按）": "Sub-task wheel (hold)",
  "开始 / 长按停止": "Start / hold to stop",
  "点一下输入框，然后按下你要用的键即可（Esc 取消）。停止＝按住同一个键 3 秒，进度条在按住 1 秒后出现。": "Click a box, then press the key you want (Esc cancels). Stop = hold the same key for 3s; the progress bar shows after 1s.",
  "恢复默认": "Reset to default"
});

/* ROUND 79/88: 首次使用说明 */
I18N.extend({
  '使用说明': 'Quick start',
  '三段说明覆盖核心工作流，可直接开始。': 'Three sections cover the core workflow — you can start right away.',
  '工具定位': 'Scope',
  '面向 UE4 / UE5 本地化的集成工具链：AES 密钥提取、PAK 解包与重打包、locres 导入导出、文本定位、字体转换与签名绕过，全部收敛在同一窗口内完成。': 'An integrated toolchain for UE4 / UE5 localization: AES key extraction, PAK unpack and repack, locres import and export, string lookup, font conversion and signature bypass — all inside one window.',
  '基本流程': 'Workflow',
  '左侧选择工具，填入输入与输出路径，执行「开始」；运行日志与错误信息统一输出至下方面板，可按需清空或导出。': 'Pick a tool on the left, fill in the input and output paths, then run Start. Logs and errors stream into the panel below, where they can be cleared or exported.',
  '快捷键': 'Hotkeys',
  '按住唤出工具轮盘，移动鼠标选取，松开即切换': 'Hold to open the tool wheel; move to select, release to switch',
  '按住唤出当前工具的子功能轮盘': 'Hold to open the sub-task wheel of the current tool',
  '执行当前任务；运行中长按至进度条完成即停止': 'Run the current task; while running, hold until the bar completes to stop',
  '全部键位可在「设置 → 快捷键」中重新绑定。': 'Every key can be rebound under Settings → Hotkeys.',
  '知道了': 'OK',
  '搜索': 'Search',
  /* ROUND 383: 批量 JSON → uasset */
  '批量': 'Batch',
  '批量转换': 'Batch convert',
  '批量生成 uasset': 'Batch → uasset',
  '源目录：里面所有 .json 都会转（保留子目录层级）': 'Source folder: every .json inside is converted (sub-folders kept)',
  '留空 = 源目录下的 _uasset 文件夹': 'Empty = the _uasset folder next to the source',
  '先选一个源目录': 'Pick a source folder first',
  '正在批量转换…': 'Converting in batch…',
  '转换中 0/0': 'Converting 0/0',
  '批量完成': 'Batch finished',
  '批量失败': 'Batch failed',
  '共 0 个 .json，开始转换…': 'Converting all .json files…',
  '源目录：': 'Source: ',
  '输出目录：': 'Output: ',
  '已选择：': 'Selected: ',
  '输出：': 'Output: ',
  '先选一个源文件': 'Pick a source file first',
  '正在导出 JSON…': 'Exporting JSON…',
  '正在生成 uasset…': 'Building uasset…',
  '已导出 JSON': 'JSON exported',
  '已生成 uasset': 'uasset built',
  '转换失败': 'Conversion failed'
  ,'JSON ⇄ uasset 转换': 'JSON ⇄ uasset converter'
  ,'把 .json 转成 .uasset，也可以反向导出；整目录批量时按原样保留子目录层级。': 'Turn .json into .uasset or export the other way; batch mode keeps the sub-folder layout. Only UAssetGUI-exported .json can be converted (FModel array JSON is not supported).'
  /* ROUND 818: 转储内存 / 进程选择 / 状态提示 英文补齐 */
  ,"转储内存": "Dump memory"
  ,"转储进程内存": "Dump process memory"
  ,"把游戏进程的可写内存区域转储到本地（默认 <游戏目录>\\mem），转储后用「扫内存」扫描明文密钥。": "Dump the game process's writable memory to disk (default <game folder>\\mem), then scan it for plaintext keys with \"Scan memory\"."
  ,"在进程内存转储中检索明文密钥；先用「转储内存」把进程内存转储到 <游戏目录>\\mem，再用本工具扫描。": "Search a process memory dump for plaintext keys; first dump the process memory to <game folder>\\mem with \"Dump memory\", then scan it here."
  ,"输出目录（空 = <游戏目录>\\mem）": "Output folder (empty = <game folder>\\mem)"
  ,"最大转储（MB）": "Max dump (MB)"
  ,"默认 8192": "Default 8192"
  ,"没找到游戏": "No game found"
  ,"删除": "Delete"
  ,"智谱 GLM": "Zhipu GLM"
  ,"重新读取 AESKEY 文件": "Reload AESKEY file"
  ,"正在打开目录选择…": "Opening folder picker…"
  ,"正在打开文件选择…": "Opening file picker…"
  ,"请先选择进程（点「刷新」列出游戏进程）": "Select a process first (click Refresh to list game processes)"
  ,"已刷新": "Refreshed"
  ,"刷新失败": "Refresh failed"
  ,"该索引不可用，请删除后重新建立。": "This index is unusable. Delete it and rebuild."
  ,"该索引不可用，请删除后重新建立": "This index is unusable. Delete it and rebuild."
  ,"从上方点选一个索引": "Pick an index above"
  ,"选择索引来源后点击「新建索引」": "Choose an index source, then click \"New index\""

  ,"更新": "Update"
  ,"选择左侧文字，查看来源和位置。": "Select a text on the left to view its source and position."
  ,"选择左侧文字，查看地址、模块偏移和资产来源": "Select a text on the left to view its address, module offset and asset source"
  ,"选择左侧文字，查看 Key、资产和偏移。": "Select a text on the left to view its Key, asset and offset."
  ,"选择左侧文本查看本地来源。": "Select a text on the left to view its local source."
  ,"选择左侧文本查看 Key、资产和偏移。": "Select a text on the left to view its Key, asset and offset."
  ,"选择抓取结果查看进程地址或画面位置。": "Select a capture result to view its process address or screen position."
  ,"点击左侧文字，查看画面位置和资产来源。": "Click a text on the left to view its screen position and asset source."
  ,"点击左侧文字，查看地址、模块偏移和资产来源。": "Click a text on the left to view its address, module offset and asset source."
  ,"可以切换游戏语言后重试。": "You can switch the game language and try again."
  ,"正在识别…": "Recognizing…"
  ,"正在读取…": "Reading…"
  ,"正在识别游戏窗口当前画面…": "Recognizing the current game window…"
  ,"画面识别失败，请重试。": "Screen recognition failed, please try again."
  ,"正在读取游戏进程内存里的文本…": "Reading text from the game process memory…"
  ,"读取失败，请重试。": "Read failed, please try again."
  ,"没有匹配的文本": "No matching text"
  ,"当前没有可浏览的记录。请选择其他索引或新建索引。": "No records to browse. Pick another index or create a new one."
  ,"当前分类没有记录，请选择其他分类或扫描资产。": "This category has no records. Pick another category or scan assets."
  ,"扫描只更新列表，点击导出后才写入 CSV。": "Scanning only updates the list; the CSV is written when you click Export."
  ,"当前页没有可导出的文本": "No exportable text on this page"
  ,"复制失败": "Copy failed"
  ,"查询失败": "Query failed"
  ,"导出失败": "Export failed"
  ,"索引不可用，请删除后重新建立": "Index unavailable; delete and rebuild it"
  ,"尚未选择索引": "No index selected"
  ,"还没有索引，请点击「新建索引」": "No indexes yet; click \"New index\""
  ,"点选上方索引查看文本": "Pick an index above to view texts"
  ,"请先新建索引": "Create an index first"
  ,"仍可使用搜索框离线查找默认索引。": "You can still use the search box to look up the default index offline."
  ,"未命名": "Unnamed"
  ,"不可用": "Unavailable"
  ,"还没有索引。在顶部填写资产目录或 PAK 路径后点「新建索引」，会用游戏名自动建一个索引。": "No indexes yet. Fill in an asset folder or PAK path at the top and click \"New index\"; an index named after the game will be created."
  ,"打开失败": "Open failed"
  ,"打开目录失败，": "Failed to open folder, "
  ,"筛选本次抓取的文本": "Filter the captured texts"
  ,"进程文本定位": "Process text locate"
  ,"无法确认现有索引，请先刷新列表": "Cannot confirm the existing index; refresh the list first"
  ,"请更新页面并重启工具箱后再读取 PAK": "Update and restart the toolbox before reading the PAK again"
  ,"AES Key 应为 64 位十六进制，可带 0x 前缀": "AES Key must be 64 hex digits (0x prefix allowed)"
  ,"请先在顶部填写 PAK 路径或资产目录": "Fill in the PAK path or asset folder at the top first"
  ,"无法从来源路径推断索引名，请检查来源路径": "Cannot infer the index name from the source path; check the source path"
  ,"正在建立多语言索引，大型目录可能需要几分钟…": "Building the multi-language index; large folders may take a few minutes…"
  ,"更新索引": "Update index"
  ,"新建索引": "New index"
  ,"当前运行的 EXE 不支持 PAK 索引，请更新并重启工具箱": "The running EXE does not support PAK indexing; update and restart the toolbox"
  ,"索引任务状态丢失，请重试": "Index job state lost, please retry"
  ,"还没有可导出的文本": "No text to export yet"
  ,"已选目录，点「新建索引」后生效": "Folder selected; click \"New index\" to apply"
  ,"（未选 .usmap）": "(no .usmap selected)"
  ,"（未设置 mapping 目录）": "(no mapping folder set)"
  ,"当前 EXE 不支持文本工作区，请安装新版后端": "The running EXE does not support the text workspace; install the latest version"
  ,"先在上面填「资产路径」": "Fill in the asset path above first"
  ,"已固定输出目录": "Output folder pinned"
  ,"已取消固定": "Output folder unpinned"
  ,"写回失败": "Write-back failed"
  ,"已保存": "Saved"
  ,"保存失败": "Save failed"
  ,"默认输出目录已恢复": "Default output folder restored"
  ,"输出还是空的": "Output is empty"
  ,"自动识别": "Auto-detect"
  ,"先填游戏目录": "Fill in the game folder first"
  ,"请先手动选一次": "Pick one manually first"
  ,"目录读取失败": "Failed to read the folder"
  ,"mapping 已清空": "Mapping cleared"
  ,"读取 UAssetGUI 版本失败": "Failed to read UAssetGUI version"
  ,"先选目标进程": "Select the target process first"
  ,"先填 Dumper-7.dll 路径": "Fill in the Dumper-7.dll path first"
  ,"注入中…": "Injecting…"
  ,"注入完成": "Injection complete"
  ,"先设置程序路径": "Set the program path first"
  ,"已启动": "Started"
  ,"开发中": "Under development"
  ,"与后台作业失联（已结束）": "Lost contact with the background job (finished)"
  ,"读取 pak 信息…": "Reading pak info…"
  ,"pak 读取失败": "Failed to read pak"
  ,"这个模块还没做": "This module is not implemented yet"
  ,"请先在上方填写游戏目录（或手动填输出目录）": "Fill in the game folder above (or the output folder manually)"
  ,"请先在顶部填写 PAK 路径": "Fill in the PAK path at the top first"
  ,"已发送停止": "Stop sent"
  ,"正在识别 Shipping.exe 与 Paks…": "Detecting Shipping.exe and Paks…"
  ,"只识别到一部分，可手动补齐": "Partially detected; fill in the rest manually"
  ,"没有识别到 exe / Paks，请手动填写": "No exe / Paks found; fill in manually"
  ,"探测中…": "Detecting…"
  ,"探测完成，记得点保存目标": "Detection complete — remember to save the target"
  ,"目标已保存": "Target saved"
  ,"设置已保存": "Settings saved"
  ,"已选择目录": "Folder selected"
  ,"已取消": "Cancelled"
  ,"已填入 pak": "Pak filled in"
  ,"已填入 exe": "Exe filled in"
  ,"已填入目录，点自动探测": "Folder filled in; click Auto-detect"
  ,"已收到文件夹，正在读取真实路径…": "Folder received, resolving its real path…"
  ,"没定位到，已打开目录选择…": "Not found; opening the folder picker…"
  ,"请先在左侧打开「工作流」再拖入游戏文件夹": "Open Workflow on the left before dropping a game folder"
  ,"拖入失败：请改用「选择」按钮，或直接粘路径": "Drop failed: use the Choose button or paste a path instead"
  ,"已打开": "Opened"
  ,"留空 = 设置中的默认输出目录": "Empty = the default output folder in Settings"
  ,"留空 = 设置中的默认输出目录（可直接 Ctrl+V 粘贴）": "Empty = the default output folder in Settings (Ctrl+V to paste)"
  ,"锁定抓取文本的语种。": "Lock the language of captured text."
  ,"自动：内存不限语言；本机未发现 Windows OCR 语言包，画面识别不可用。": "Auto: memory keeps all languages; no Windows OCR language pack found; screen recognition unavailable."
  ,"以底包 locres 为基础写入 CSV 的 target 列（source 只作原文对照，不会顶替译文）；CSV 中新增的 key 会追加为新条目，并在输出 locres 旁生成 source/target 分明的三列对照表。": "Writes the CSV target column onto the base locres (source is kept only as the original text and never overrides the translation); keys newly added in the CSV are appended as new entries, and a three-column source/target comparison table is written next to the output locres."
  ,"留空 = output\\locres_import\\<底包名>_cn.locres": "Empty = output\\locres_import\\<base name>_cn.locres"
  ,"留空 = output\\locres_build\\build.locres": "Empty = output\\locres_build\\build.locres"
  ,"检查游戏 PAK 是否有 locres 文件": "Check game PAKs for locres files"
  ,"扫描 Paks 目录、.pak 文件或游戏目录，列出每个 PAK 里是否包含 .locres 文件及其路径。加密 PAK 需填 AES Key。": "Scans a Paks folder, .pak file or game folder and lists whether each PAK contains .locres files and their paths. Enter an AES Key for encrypted PAKs."
  ,"仅加密 PAK 需要，64 位十六进制": "Only needed for encrypted PAKs: 64 hex characters"
  ,"AES Key（可选）": "AES Key (optional)"
  ,"请选择文件或目录": "Select files or folders"
});
