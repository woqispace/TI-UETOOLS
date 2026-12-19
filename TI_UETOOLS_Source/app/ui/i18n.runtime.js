/* ROUND 74: 运行时输出翻译
 * 工具脚本（raosig / loccheck / stfinder / UEKeyHunter）自己打印的是中文，
 * 这里在「输出」面板渲染前逐行做一次映射：英文界面下换成英文，中文界面原样返回。
 * 只做整行/行首锚点匹配，避免误伤路径里的中文。
 */
(function () {
  'use strict';
  var RULES = [
    [/^请先选择进程（点「刷新」列出游戏进程）$/, 'Select a process first (click Refresh to list game processes)'],
    [/^请先选择游戏目录$/, 'Select the game folder first'],
    /* ---- 通用状态 ---- */
    [/^结束，退出码 (\d+)$/, 'Finished with exit code $1'],
    [/^已停止$/, 'Stopped'],
    [/^就绪$/, 'Ready'],
    [/^运行中$/, 'Running'],
    [/^(·\s*)?运行中\u2026$/, '$1Running\u2026'],
    [/^(·\s*)?运行中\u2026\s*(\d+)\s*s$/, '$1Running\u2026 $2s'],
    [/^运行中\u2026\s*(\d+)\s*s$/, 'Running\u2026 $1s'],
    [/^开始$/, 'Started'],
    [/^\[\!\]\s*没找到 exe\s*$/, '[!] No exe found'],
    [/^在 (.+?) 下没找到 exe（可以直接把 exe 拖给本工具）$/, 'No exe found under $1 (you can also drag an exe onto this tool)'],
    [/^在 (.+?) 下没找到 exe$/, 'No exe found under $1'],
    [/^路径不存在:\s*(.+)$/, 'Path does not exist: $1'],
    [/^找不到 (.+?):\s*(.+)$/, 'Not found $1: $2'],
    [/^找不到 (.+)$/, 'Not found: $1'],
    [/^文件不存在：\s*(.+)$/, 'File not found: $1'],
    [/^目录不存在：\s*(.+)$/, 'Folder not found: $1'],
    [/^目录不存在$/, 'Folder not found'],
    [/^没有在跑的任务$/, 'No running task'],
    [/^需要 pid 和 dll$/, 'pid and dll are required'],
    [/^剪贴板正被其它程序占用$/, 'Clipboard is busy in another app'],
    [/^读取剪贴板失败：\s*(.+)$/, 'Failed to read clipboard: $1'],
    [/^缺少 (.+)$/, 'Missing $1'],
    [/^解析 CSV 失败：\s*(.+)$/, 'Failed to parse CSV: $1'],
    [/^导出失败：\s*(.+)$/, 'Export failed: $1'],
    [/^编译失败 \(exit=(.+?)\)$/, 'Build failed (exit=$1)'],

    /* ---- raosig ---- */
    [/^注意：(.+?) 没有可劫持的导入 DLL（这是启动器\/包装 exe），自动改用真正的游戏本体：$/, 'Note: $1 has no hijackable imports (it is a launcher/wrapper exe); switching to the real game binary:'],
    [/^注意：(.+?) 没有可劫持的导入 DLL，自动改用 (.+)$/, 'Note: $1 has no hijackable imports; switching to $2'],
    [/^发现 (\d+) 个候选 exe，自动选最像游戏本体的那个：$/, 'Found $1 candidate exes; picking the one that looks like the game binary:'],
    [/^目标 exe\s*:\s*(.+)$/, 'Target exe : $1'],
    [/^架构\s*:\s*(.+)$/, 'Arch       : $1'],
    [/^导入的 DLL\s+导出数\s+同目录有\s+评价$/, 'Imported DLL / exports / present / score'],
    [/^建议宿主：\s*(.+)$/, 'Suggested host: $1'],
    [/^（没有明显首选，从“可用”里挑导出少的）$/, '(no obvious pick — choose a "usable" one with few exports)'],
    [/^已清理旧代理:\s*(.+)$/, 'Removed old proxies: $1'],
    [/^保留临时目录（--keep-work）:\s*(.+)$/, 'Kept temp folder (--keep-work): $1'],
    [/^已清理临时目录:\s*(.+)$/, 'Removed temp folder: $1'],
    [/^已删除临时目录:\s*(.+)$/, 'Deleted temp folder: $1'],
    [/^已删除代理 DLL:\s*(.+)$/, 'Deleted proxy DLL: $1'],
    [/^清理完成：临时目录 (\d+) 个（释放 (.+?) KB），代理 DLL (\d+) 个$/, 'Cleanup done: $1 temp folders ($2 KB freed), $3 proxy DLLs'],
    [/^代码补丁\s*:\s*(.+)$/, 'Code patch : $1'],
    [/^编译器\s*:\s*(.+)$/, 'Compiler   : $1'],
    [/^编译输出:\s*(.+?) \((\d+) B\)$/, 'Build output: $1 ($2 B)'],
    [/^导出校验:\s*目标 (\d+) \/ 代理 (\d+) \/ 缺 (\d+) \/ 多 (\d+)$/, 'Export check: target $1 / proxy $2 / missing $3 / extra $4'],
    [/^  缺少:\s*(.+)$/, '  missing: $1'],
    [/^导出表不一致，拒绝部署$/, 'Export table mismatch — deployment refused'],
    [/^依赖:\s*(.+)$/, 'Imports: $1'],
    [/^  注意：额外依赖 (.+?)（通常也能跑）$/, '  note: extra imports $1 (usually fine)'],
    [/^未部署（加 --deploy 才会拷进游戏目录）。生成物:\s*(.+)$/, 'Not deployed (add --deploy to copy into the game folder). Output: $1'],
    [/^已备份原 (.+?) -> (.+)$/, 'Backed up original $1 -> $2'],
    [/^目标位置已是本工具产物，跳过备份$/, 'Target is already this tool\'s output — backup skipped'],
    [/^已部署:\s*(.+)$/, 'Deployed: $1'],
    [/^已写说明:\s*(.+)$/, 'Wrote note: $1'],
    [/^写说明失败（不影响 DLL）:\s*(.+)$/, 'Failed to write note (DLL is fine): $1'],
    [/^已还原备份:\s*(.+)$/, 'Backup restored: $1'],
    [/^已卸载 (.+)$/, 'Uninstalled $1'],
    [/^自动宿主\s*:\s*(.+)$/, 'Auto host  : $1'],
    [/^注入参数\s*:\s*(.+)$/, 'Inject args: $1'],
    [/^找到 (\d+) 个候选 exe（深度 (\d+)）$/, 'Found $1 candidate exes (depth $2)'],
    [/^exe\s+推荐宿主$/, 'exe / suggested host'],
    [/^(.+?) 跳过（非 x64）$/, '$1 skipped (not x64)'],
    [/^(.+?) 跳过（无可劫持导入）$/, '$1 skipped (no hijackable imports)'],
    [/^(.+?) 跳过（(.+?)）$/, '$1 skipped ($2)'],
    [/^只扫描不动作。加 --apply 就对上面每个游戏编译\+部署。$/, 'Scan only. Add --apply to build+deploy for every game above.'],
    [/^  失败:\s*(.+)$/, '  failed: $1'],
    [/^这个 exe 没有可劫持的导入 DLL（可能全走 ApiSet，或静态链接）。$/, 'This exe has no hijackable imports (ApiSet-only or statically linked).'],
    [/^找不到系统 DLL:\s*(.+)$/, 'System DLL not found: $1'],
    [/^(.+?) 没有可转发的具名导出$/, '$1 has no named exports to forward'],
    [/^--patch 格式应为 RVA:HEX，例如 --patch 0x19F2C7F:EB04$/, '--patch must be RVA:HEX, e.g. --patch 0x19F2C7F:EB04'],
    [/^找不到 vcvars64\.bat（需要 VS2022 的“使用 C\+\+ 的桌面开发”）。详见 README。$/, 'vcvars64.bat not found (needs VS2022 "Desktop development with C++"). See README.'],

    /* ---- loccheck ---- */
    [/^扫了 (\d+) 个资产，抓到 (\d+) 条唯一 key$/, 'Scanned $1 assets, collected $2 unique keys'],
    [/^CSV 读到 (\d+) 行$/, 'CSV loaded: $1 rows'],
    [/^没有可写的内容。$/, 'Nothing to write.'],
    [/^模板:\s*(.+?)（(\d+) 条，header (\d+) B，trailer (\d+) B）$/, 'Template: $1 ($2 entries, header $3 B, trailer $4 B)'],
    [/^模板: 无（内置头 (\d+) B \/ 尾 (\d+) B \/ 命名空间记录 (.+?)）$/, 'Template: none (built-in header $1 B / trailer $2 B / namespace record $3)'],
    [/^写成 (\d+) 条（新建 (\d+) \/ 复用模板 (\d+) \/ 跳过 (\d+)）-> (.+?) \((\d+) B\)$/, 'Wrote $1 entries (new $2 / reused $3 / skipped $4) -> $5 ($6 B)'],
    [/^自检: 条数 (\d+)，回读重建 (.+)$/, 'Self-check: $1 entries, read-back rebuild $2'],
    [/^不一致!$/, 'MISMATCH!'],
    [/^找不到 locres:\s*(.+)$/, 'locres not found: $1'],
    [/^找不到 repak\.exe（用 --repak 指定）$/, 'repak.exe not found (pass --repak)'],
    [/^暂存:\s*(.+)$/, 'Staged: $1'],
    [/^包内路径:\s*(.+?)   （引擎就是按这个路径找的，名字必须叫 Game\.locres）$/, 'In-pak path: $1   (the engine looks here; the file must be named Game.locres)'],
    [/^执行:\s*(.+)$/, 'Run: $1'],

    /* ---- UEKeyHunter ---- */
    [/^扫描 (.+?) \.\.\.$/, 'Scanning $1 ...'],
    [/^找到 (\d+) 个候选$/, 'Found $1 candidates'],
    [/^命中 (\d+) 个$/, 'Matched $1'],
    [/^跳过 (.+)$/, 'Skipped $1'],
    [/^完成$/, 'Done'],
    [/^完成，用时 (.+)$/, 'Done in $1'],
    [/^校验 (.+?) \.\.\.$/, 'Verifying $1 ...'],
    [/^检查 (\d+) 个 key \.\.\.$/, 'Checking $1 keys ...'],
    [/^没有 (.+) 目录$/, 'No $1 folder'],
    [/^清理 (.+)$/, 'Cleaning $1'],
    [/^已删除 (\d+) 个文件$/, 'Deleted $1 files'],
    [/^找不到 (.+?) 目录$/, 'Folder not found: $1']
  ];

  function lang() {
    try {
      if (window.I18N && typeof I18N.lang === 'function' && I18N.lang() === 'en') return 'en';
      if ((localStorage.getItem('ti-lang') || '') === 'en') return 'en';
    } catch (e) { /* ignore */ }
    return 'zh';
  }

  function RT(line) {
    if (typeof line !== 'string' || !line) return line;
    if (lang() !== 'en') return line;
    if (!/[\u4e00-\u9fff]/.test(line)) return line;
    var head = '';
    var body = line;
    var m = /^(\s*)/.exec(line);
    if (m && m[1]) { head = m[1]; body = line.slice(head.length); }
    for (var i = 0; i < RULES.length; i++) {
      if (RULES[i][0].test(body)) {
        return head + body.replace(RULES[i][0], RULES[i][1]);
      }
    }
    return line;
  }

  window.RT = RT;
})();
