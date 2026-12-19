/* TI UETOOLS — 界面文案中英切换（V1.1.2）
   做法：以「中文原文 → 英文」字典替换文本节点与 placeholder/title，
   切换回中文时用记忆的原文还原；英文模式下用 MutationObserver 跟随动态渲染。 */
(function () {
  var LANG = 'zh';
  var EN = {
    /* 菜单骨架 */
    '菜单': 'Menu', '关闭': 'Close', '个性化': 'Appearance', '设置': 'Settings',
    '版本': 'Version', '关于': 'About', '保存': 'Save', '保存仓库': 'Save repository',
    '检查更新': 'Check for updates', '刷新': 'Refresh', '更新日志': 'Changelog',

    /* 个性化 */
    '界面主题': 'Theme', '界面语言': 'Language', '黑': 'Dark', '白': 'Light', '粉': 'Pink',
    '点一下立刻生效，写进 exe 同目录的 settings.json，下次打开还是这套。':
      'Applies immediately, saved to settings.json beside the exe.',
    '切换语言后，工具面板的说明文字同样跟随变化。':
      'Switching the language also updates the tool panels.',

    /* 设置 */
    '工具箱路径': 'TI UETOOLS path', '性能': 'Performance', '关闭动画': 'Disable animations',
    '使用 GPU 加速': 'Use GPU acceleration', '默认输出目录': 'Default output folder',
    'Mappings 文件夹': 'Mappings folder', '选择文件夹': 'Choose folder',
    '清理缓存': 'Clear cache', '打开工具箱目录': 'Open TI UETOOLS folder',
    '工具箱根目录。全部内置工具与运行依赖位于其下的 ': 'TI UETOOLS root. Bundled tools and runtime dependencies live in ',
    ' 子目录，后续通过仓库安装的工具同样安装至此。': ' under it; tools installed from the repository land there too.',
    '关闭后立即停用全部过渡与折叠动画，不影响功能执行。GPU 加速切换后需重启程序方可生效。':
      'Turns off every transition and collapse animation immediately. GPU acceleration applies after restart.',
    '输出型任务的输出路径留空时，默认写入该目录。':
      'When a task output path is left empty, results go to this folder.',
    '留空 = 工具箱目录下的 output': 'Empty = output folder inside TI UETOOLS',
    'UAssetGUI / FModel / DUMP 面板会从这个目录列出 .usmap，方便快速切换。':
      'The UAssetGUI / FModel / DUMP panels list .usmap files from this folder.',

    /* 版本 */
    '当前版本': 'Current version', 'GitHub 仓库': 'GitHub repository',
    'GitHub Token（可选）': 'GitHub token (optional)',
    '版本号取自 catalog.json 的 app.version；后续更新以 GitHub 仓库的 Release 为准。':
      'Version comes from app.version in catalog.json; updates follow the latest GitHub Release.',
    '填写仓库后可用于检查更新与下载新版本；留空则只做本地版本展示。 支持 owner/repo 或完整地址。':
      'Fill in the repository to check for updates. owner/repo or a full URL both work.',
    '留空则使用匿名请求（每小时 60 次）；填写后配额提升至 5000 次并支持私有仓库。':
      'Empty uses anonymous requests (60/hour); a token raises the limit to 5000/hour and supports private repos.',

    /* 关于 */
    'TI 工具箱 · UE4/5 工具箱': 'TI UETOOLS · UE4/5 Toolkit',
    '功能': 'Features', '优点': 'Highlights', '新增': 'What is new', '免责声明': 'Disclaimer',
    '统一入口：密钥、解包、文本、打包、验签在同一进程内完成，免去跨工具链切换':
      'One entry point: key extraction, unpacking, text work, packing and signature bypass in a single process.',
    '参数可复用：目标目录与密钥按模块独立持久化，exe / pak 路径自动探测':
      'Reusable parameters: per-module target folders and keys persist; exe / pak paths are auto-detected.',
    '过程可追溯：调用的命令、参数与输出完整落日志，支持复现与审计':
      'Traceable: every command, parameter and output is logged for reproduction and audit.',
    '可扩展：工具定义与调用命令由 catalog.json 声明，新增工具无需改动主程序':
      'Extensible: tools and their commands are declared in catalog.json; adding one needs no code change.',

    /* 侧栏与模块 */
    '工具': 'Tools', '主页': 'Home', 'AES 提取': 'AES Keys', '文本': 'Text',
    '绕签名': 'Signature', '解包': 'Unpack', '打包': 'Pack', '资产查看': 'Assets',
    '仓库': 'Repository', '开发中': 'WIP', '工作流': 'Workflow',
    '请先在左侧打开「工作流」再拖入游戏文件夹': 'Open Workflow in the sidebar before dropping a game folder.',
    '欢迎使用TI工具箱': 'Welcome to TI UETOOLS',

    /* 通用按钮与状态 */
    '开始': 'Start', '停止': 'Stop', '就绪': 'Ready', '清空': 'Clear', '复制': 'Copy',
    '选择': 'Browse', '查找目录': 'Browse', '打开程序目录': 'Open folder',
    '启动': 'Launch', '已安装': 'Installed', '未安装': 'Missing', '默认': 'Default',
    '已选择': 'Selected', '未设置': 'Not set', '已设置': 'Set',
    '已收录': 'Collected', '展开': 'Expand', '收起': 'Collapse',
    '目标已保存': 'Target saved', '设置已保存': 'Settings saved', '保存失败': 'Save failed',
    '还没有收录，跑一次扫描试试': 'Nothing collected yet — run a scan first',

    /* 常用参数与任务标题 */
    'PAK 文件': 'PAK file', 'AES KEY（可选）': 'AES key (optional)', '解包目录': 'Output folder',
    '输入目录': 'Input folder', '输出 PAK': 'Output PAK', '挂载点': 'Mount point',
    'PAK 版本': 'PAK version', '压缩（可选）': 'Compression (optional)',
    'LOCRES 文件': 'LOCRES file', '输出 CSV': 'Output CSV', '输出目录': 'Output folder',
    '资产目录（解包后的 CONTENT）': 'Asset folder (unpacked CONTENT)',
    '资产路径（解包后的 CONTENT）': 'Asset folder (unpacked CONTENT)',
    '起始偏移（可空）': 'Start offset (optional)', '结束偏移（可空）': 'End offset (optional)',
    '覆盖已有文件（--force）': 'Overwrite existing files (--force)',
    '工具设置路径': 'Tool paths', '工具路径': 'Tool paths',
    '扫可执行文件': 'Scan executable', '扫代码立即数': 'Scan code immediates',
    '扫内存': 'Scan memory', '扫文本': 'Scan text', '解 DPAPI': 'Decrypt DPAPI',
    '校验 key': 'Verify key', '列出 pak 里的文件': 'List files in pak',
    'pak 头信息': 'pak header', '解包': 'Unpack', '普通 pak': 'Plain pak'
  };

  /* ROUND 798: 带数字/路径的动态句子用规则翻译（整句字典匹配不到） */
  var RULES = [
    [/^([\d,]+) 条$/, '$1 items'],
    [/^选中 ([\d,]+)$/, '$1 selected'],
    [/^本页 ([\d,]+) 条$/, '$1 items on this page'],
    [/^第 ([\d,]+) \/ ([\d,]+) 页$/, 'Page $1 / $2'],
    [/^第 ([\d,]+) 页$/, 'Page $1'],
    [/^索引存放：[\s]*(.+)$/, 'Index folder: $1'],
    [/^(\d+) 个功能$/, '$1 tools'],
    [/^UE ([0-9.]+) · 未指定 mapping$/, 'UE $1 · no mapping set'],
    [/^已收录 (\d+)$/, 'Collected $1'],
    [/^([\d,]+) 条 · (.+)$/, '$1 items · $2'],
    [/^(.+) · ([\d,]+) 条 · (.+)$/, '$1 · $2 items · $3']
    ,[/^已加密保存 (.+)$/, 'Saved (encrypted) $1']
    ,[/^(.+?) · (\d+) 条术语$/, '$1 · $2 terms']
    ,[/^(.+?) · ([\d,]+) 条术语$/, '$1 · $2 terms']
    ,[/^索引存放：\s*(.+)$/, 'Index folder: $1']
    ,[/^已用 UAssetGUI 打开 (.+)$/, 'Opened $1 with UAssetGUI']
    ,[/^打开失败：(.+)$/, 'Open failed: $1']
    ,[/^打开失败: (.+)$/, 'Open failed: $1']
    ,[/^已另存到 (.+?)（改动 (\d+) 条，备份 (.*)）$/, 'Saved as $1 ($2 changes, backup $3)']
    ,[/^已写回 (.+?)（改动 (\d+) 条，备份 (.*)）$/, 'Written back to $1 ($2 changes, backup $3)']
    ,[/^保存失败: (.+)$/, 'Save failed: $1']
    ,[/^默认输出目录已保存：(.+)$/, 'Default output folder saved: $1']
    ,[/^已导出：(.+)$/, 'Exported: $1']
    ,[/^导出失败：(.+)$/, 'Export failed: $1']
    ,[/^已读取：UE (.+)$/, 'Read: UE $1']
    ,[/^已刷新 mapping 列表$/, 'Mapping list refreshed']
    ,[/^已切换 mapping：(.+)$/, 'Switched mapping: $1']
    ,[/^已选映射：(.+)$/, 'Mapping selected: $1']
    ,[/^已切换 UAssetGUI 版本：(.+)$/, 'Switched UAssetGUI version: $1']
    ,[/^切换失败，(.+)$/, 'Switch failed, $1']
    ,[/^已列出 (\d+) 个进程$/, 'Listed $1 processes']
    ,[/^注入失败：(.+)$/, 'Injection failed: $1']
    ,[/^FModel 设置写入失败：(.+)$/, 'Failed to write FModel settings: $1']
    ,[/^启动失败：(.+)$/, 'Launch failed: $1']
    ,[/^完成（exit 0）$/, 'Done (exit 0)']
    ,[/^结束，退出码 (-?\d+)$/, 'Finished, exit code $1']
    ,[/^repak 打不开这个 pak（版本\/密钥）$/, 'repak can\'t open this pak (version/key)']
    ,[/^pak 已读取 · (\d+) 个文件$/, 'Pak loaded · $1 files']
    ,[/^请先选择进程（点「刷新」列出游戏进程）$/, 'Select a process first (click Refresh to list game processes)']
    ,[/^请先选择游戏目录$/, 'Select the game folder first']
    ,[/^起不来：(.+)$/, 'Failed to start: $1']
    ,[/^探测失败：(.+)$/, 'Detection failed: $1']
    ,[/^已选择文件：(.+)$/, 'File selected: $1']
    ,[/^已填入 (.+)$/, 'Filled in $1']
    ,[/^收到 (\d+) 项，已填入第一项$/, 'Got $1 item(s), filled the first one']
    ,[/^已收到路径：(.+)$/, 'Path received: $1']
    ,[/^未拿到路径，正在按文件夹名定位「(.+)」…$/, 'No path received; locating folder "$1" by name…']
    ,[/^已按文件夹名定位：(.+)$/, 'Located by folder name: $1']
    ,[/^正在接收文件 (.+)…$/, 'Receiving file $1…']
    ,[/^拖入失败：(.+)$/, 'Drop failed: $1']
    ,[/^请输入 1 - (\d+) 之间的页码$/, 'Enter a page between 1 and $1']
    ,[/^已复制 (\d+) 条原文$/, 'Copied $1 source texts']
    ,[/^已复制 (\d+) 个来源$/, 'Copied $1 sources']
    ,[/^已导出 (.+)$/, 'Exported $1']
    ,[/^导出失败，(.+)$/, 'Export failed, $1']
    ,[/^已删除索引 (.+)$/, 'Deleted index $1']
    ,[/^索引管理不可用，(.+)$/, 'Index management unavailable, $1']
    ,[/^索引不可用：(.+)$/, 'Index unavailable: $1']
    ,[/^已切换到 (.+)$/, 'Switched to $1']
    ,[/^已导出整表 (\d+) 条：(.+)$/, 'Exported full table ($1 rows): $2']
    ,[/^正在建立索引 (.+)$/, 'Building index: $1']
    ,[/^正在建立索引：(.+)$/, 'Building index: $1']
    ,[/^索引完成，共 (\d+) 条。可直接离线查或点击已抓取的原文。$/, 'Index built: $1 entries. Search offline or click a captured source text.']
    ,[/^已切换语言：(.+)$/, 'Switched language: $1']
    ,[/^已替换 UAG mapping：(.+)$/, 'Replaced UAG mapping: $1']
    ,[/^已替换 UAG 版本：(.+)$/, 'Replaced UAG version: $1']
    ,[/^已切换 UAG mapping：(.+)$/, 'Switched UAG mapping: $1']
    ,[/^已切换游戏语言：英语$/, 'Game language switched: English']
    ,[/^已切换游戏语言：自动$/, 'Game language switched: Auto']
    ,[/^已切换游戏语言：简体中文$/, 'Game language switched: Simplified Chinese']
    ,[/^已切换游戏语言：繁体中文$/, 'Game language switched: Traditional Chinese']
    ,[/^已切换游戏语言：(.+)$/, 'Game language switched: $1']
    ,[/^正在整理 (\d+) 条记录…$/, 'Organizing $1 records…']
    ,[/^正在用 UAssetGUI 解析 (.+) …$/, 'Parsing $1 with UAssetGUI…']
    ,[/^正在打开 UAssetGUI 并跳转 Export (\d+) …$/, 'Opening UAssetGUI and jumping to Export $1…']
    ,[/^已打开 UAssetGUI 并跳转至 Export (\d+)$/, 'Opened UAssetGUI and jumped to Export $1']
    ,[/^跳转失败，(.+)$/, 'Jump failed, $1']
    ,[/^精准定位完成：(\d+) 处 · (.+)s$/, 'Locate complete: $1 hits · $2s']
    ,[/^精准定位失败，(.+)$/, 'Locate failed, $1']
    ,[/^正在精准定位 (.+) …$/, 'Locating $1…']
    ,[/^当前文本共 (\d+) 个抓取位置$/, 'Current text has $1 capture positions']
    ,[/^本地索引查询失败：(.+)$/, 'Local index query failed: $1']
    ,[/^正在本机识别当前画面并反查来源…$/, 'Recognizing the current screen and looking up its source…']
    ,[/^识别失败，(.+)$/, 'Recognition failed, $1']
    ,[/^正在扫描进程内存并反查来源…$/, 'Scanning process memory and looking up sources…']
    ,[/^读取超时，可以重试$/, 'Read timed out; you can retry']
    ,[/^读取失败，(.+)$/, 'Read failed, $1']
    ,[/^正在建立多语言索引，大型目录可能需要几分钟…$/, 'Building the multi-language index; large folders may take a few minutes…']
    ,[/^索引失败，(.+)$/, 'Index failed, $1']
    ,[/^\[索引\] 失败：(.+)$/, '[Index] Failed: $1']
    ,[/^建索引失败，(.+)$/, 'Failed to build index, $1']
    ,[/^操作失败，(.+)$/, 'Operation failed, $1']
    ,[/^选目录失败，(.+)$/, 'Folder selection failed, $1']
    ,[/^正在导出整表…$/, 'Exporting full table…']
    ,[/^未知错误$/, 'Unknown error']
    ,[/^按当前来源与语言更新索引“(.+)”$/, 'Update index "$1" with the current source and language']
    ,[/^彻底删除索引“(.+)”的存放目录$/, 'Delete the folder of index "$1"']
    ,[/^删除索引“(.+)”？索引文件会被删除，需要时可重新建索引。$/, 'Delete index "$1"? Its files will be removed; you can rebuild it later.']
    ,[/^正在建立索引：(.+)$/, 'Building index: $1']
    ,[/^正在整理 (\d+) 条记录…$/, 'Organizing $1 records…']
    ,[/^锁定抓取文本的语种。$/, 'Lock the language of captured text.']
    ,[/^自动：内存不限语言；画面用本机 OCR（(.+)），可能混语种。$/, 'Auto: memory keeps all languages; screen uses local OCR ($1); mixed languages possible.']
    ,[/^自动：内存不限语言；本机未发现 Windows OCR 语言包，画面识别不可用。$/, 'Auto: memory keeps all languages; no Windows OCR language pack found; screen recognition unavailable.']
    ,[/^已锁定 英语：内存只留 英语 文本；画面用 (.+) 识别。$/, 'Locked to English: memory keeps English text only; screen uses $1 OCR.']
    ,[/^已锁定 英语：内存只留 英语 文本；本机未装 英语 OCR 包（画面不可用）。$/, 'Locked to English: memory keeps English text only; no English OCR pack installed (screen unavailable).']
    ,[/^已锁定 简体中文：内存只留 简体中文 文本；画面用 (.+) 识别。$/, 'Locked to Simplified Chinese: memory keeps Simplified Chinese text only; screen uses $1 OCR.']
    ,[/^已锁定 简体中文：内存只留 简体中文 文本；本机未装 简体中文 OCR 包（画面不可用）。$/, 'Locked to Simplified Chinese: memory keeps Simplified Chinese text only; no Simplified Chinese OCR pack installed (screen unavailable).']
    ,[/^已锁定 繁体中文：内存只留 繁体中文 文本；画面用 (.+) 识别。$/, 'Locked to Traditional Chinese: memory keeps Traditional Chinese text only; screen uses $1 OCR.']
    ,[/^已锁定 繁体中文：内存只留 繁体中文 文本；本机未装 繁体中文 OCR 包（画面不可用）。$/, 'Locked to Traditional Chinese: memory keeps Traditional Chinese text only; no Traditional Chinese OCR pack installed (screen unavailable).']
    ,[/^已锁定 日本語：内存只留 日本語 文本；画面用 (.+) 识别。$/, 'Locked to Japanese: memory keeps Japanese text only; screen uses $1 OCR.']
    ,[/^已锁定 日本語：内存只留 日本語 文本；本机未装 日本語 OCR 包（画面不可用）。$/, 'Locked to Japanese: memory keeps Japanese text only; no Japanese OCR pack installed (screen unavailable).']
    ,[/^已锁定 한국어：内存只留 한국어 文本；画面用 (.+) 识别。$/, 'Locked to Korean: memory keeps Korean text only; screen uses $1 OCR.']
    ,[/^已锁定 한국어：内存只留 한국어 文本；本机未装 한국어 OCR 包（画面不可用）。$/, 'Locked to Korean: memory keeps Korean text only; no Korean OCR pack installed (screen unavailable).']
    ,[/^已锁定 Русский：内存只留 Русский 文本；画面用 (.+) 识别。$/, 'Locked to Russian: memory keeps Russian text only; screen uses $1 OCR.']
    ,[/^已锁定 Русский：内存只留 Русский 文本；本机未装 Русский OCR 包（画面不可用）。$/, 'Locked to Russian: memory keeps Russian text only; no Russian OCR pack installed (screen unavailable).']
    ,[/^已锁定 Deutsch：内存只留 Deutsch 文本；画面用 (.+) 识别。$/, 'Locked to German: memory keeps German text only; screen uses $1 OCR.']
    ,[/^已锁定 Deutsch：内存只留 Deutsch 文本；本机未装 Deutsch OCR 包（画面不可用）。$/, 'Locked to German: memory keeps German text only; no German OCR pack installed (screen unavailable).']
    ,[/^已锁定 Français：内存只留 Français 文本；画面用 (.+) 识别。$/, 'Locked to French: memory keeps French text only; screen uses $1 OCR.']
    ,[/^已锁定 Français：内存只留 Français 文本；本机未装 Français OCR 包（画面不可用）。$/, 'Locked to French: memory keeps French text only; no French OCR pack installed (screen unavailable).']
    ,[/^已锁定 Español：内存只留 Español 文本；画面用 (.+) 识别。$/, 'Locked to Spanish: memory keeps Spanish text only; screen uses $1 OCR.']
    ,[/^已锁定 Español：内存只留 Español 文本；本机未装 Español OCR 包（画面不可用）。$/, 'Locked to Spanish: memory keeps Spanish text only; no Spanish OCR pack installed (screen unavailable).']
    ,[/^已锁定 Português：内存只留 Português 文本；画面用 (.+) 识别。$/, 'Locked to Portuguese: memory keeps Portuguese text only; screen uses $1 OCR.']
    ,[/^已锁定 Português：内存只留 Português 文本；本机未装 Português OCR 包（画面不可用）。$/, 'Locked to Portuguese: memory keeps Portuguese text only; no Portuguese OCR pack installed (screen unavailable).']
    ,[/^已锁定 Italiano：内存只留 Italiano 文本；画面用 (.+) 识别。$/, 'Locked to Italian: memory keeps Italian text only; screen uses $1 OCR.']
    ,[/^已锁定 Italiano：内存只留 Italiano 文本；本机未装 Italiano OCR 包（画面不可用）。$/, 'Locked to Italian: memory keeps Italian text only; no Italian OCR pack installed (screen unavailable).']
  ];
  function rule(k) {
    var mv = /^(.+?) (v[\d.]+)$/.exec(k);
    if (mv) { var nm = EN[mv[1]]; if (nm) return nm + ' ' + mv[2]; }
    for (var r = 0; r < RULES.length; r++) {
      if (RULES[r][0].test(k)) return k.replace(RULES[r][0], RULES[r][1]);
    }
    return '';
  }

  var TEXTS = new WeakMap();
  var ATTRS = new WeakMap();
  var MO = null, busy = false, pend = false;

  function key(t) { return (t || '').replace(/\s+/g, ' ').trim(); }

  function inLangBtn(node) {
    var p = node.parentElement;
    return !!(p && p.closest && p.closest('.theme-opt[data-lang]'));
  }

  function allText() {
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    var arr = [], n;
    while ((n = w.nextNode())) arr.push(n);
    return arr;
  }

  function applyText() {
    var arr = allText();
    for (var i = 0; i < arr.length; i++) {
      var node = arr[i];
      if (inLangBtn(node) || node.parentElement?.closest('[data-ai-content]') && !node.parentElement.closest('.ai-welcome')) continue;
      var raw = node.nodeValue, k = key(raw);
      if (!k) continue;
      if (LANG === 'en') {
        var hit = EN[k] || rule(k);
        if (!hit) continue;
        if (!TEXTS.has(node)) TEXTS.set(node, raw);
        var lead = raw.match(/^\s*/)[0], trail = raw.match(/\s*$/)[0];
        node.nodeValue = lead + hit + trail;
      } else if (TEXTS.has(node)) {
        node.nodeValue = TEXTS.get(node);
      }
    }
  }

  function applyAttrs() {
    ['placeholder', 'title', 'aria-label'].forEach(function (name) {
      document.querySelectorAll('[' + name + ']').forEach(function (el) {
        var k = key(el.getAttribute(name));
        var hit = EN[k] || rule(k);
        if (LANG === 'en') {
          if (!hit) return;
          if (!ATTRS.has(el)) ATTRS.set(el, {});
          var rec = ATTRS.get(el);
          if (rec[name] === undefined) rec[name] = el.getAttribute(name);
          el.setAttribute(name, hit);
        } else {
          var r = ATTRS.get(el);
          if (r && r[name] !== undefined) el.setAttribute(name, r[name]);
        }
      });
    });
  }

  function langButtons() {
    // 只认菜单里的语言按钮；绝不能用 document.querySelector('[data-lang]')，
    // 否则会命中 <html data-lang="zh"> 并把整页文本抹成「简体中文」。
    var btns = document.querySelectorAll('.theme-opt[data-lang]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var code = b.getAttribute('data-lang');
      if (code === 'zh') b.textContent = (LANG === 'en') ? 'Chinese' : '简体中文';
      else if (code === 'en') b.textContent = 'English';
    }
  }

  function paint() {
    if (busy) { pend = true; return; }
    busy = true;
    if (MO) MO.disconnect();
    try {
      applyText();
      applyAttrs();
      langButtons();
    } finally {
      busy = false;
      if (LANG === 'en' && MO) MO.observe(document.body, { childList: true, subtree: true });
      if (pend) { pend = false; setTimeout(paint, 0); }
    }
  }

  function watch() {
    if (MO) { MO.observe(document.body, { childList: true, subtree: true }); return; }
    MO = new MutationObserver(function (recs) {
      for (var i = 0; i < recs.length; i++) {
        if (recs[i].type === 'childList' || recs[i].type === 'characterData') { paint(); return; }
      }
    });
    MO.observe(document.body, { childList: true, subtree: true });
  }

  window.I18N = {
    // 供 i18n.catalog.js 之类的外部字典追加条目
    extend: function (extra) {
      if (!extra) return;
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) EN[k] = extra[k];
      }
      paint();
    },
    apply: function (l) {
      LANG = (l === 'en') ? 'en' : 'zh';
      // 只把语言记在 <html data-i18n>；不要用 data-lang，否则任何
      // closest('[data-lang]') 都会命中根节点，把整页文本判成“语言按钮”。
      try { document.documentElement.setAttribute('data-i18n', LANG); } catch (e) {}
      if (LANG === 'en') watch(); else if (MO) MO.disconnect();
      paint();
    },
    retranslate: paint,
    lang: function () { return LANG; }
  };
})();
