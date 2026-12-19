**[简体中文](README.md) | [English](README.en.md)**

<div align="center">

# TI UETOOLS · TI工具箱

**UE4 / UE5 游戏资源处理与汉化一站式桌面工具箱**

密钥提取 · 解包 / 打包 · 文本定位 · AI 翻译 · locres / 蓝图文本汉化 · 绕签名

![Version](https://img.shields.io/badge/version-V1.5.0-d6336c)
![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-2b1620)
![UI](https://img.shields.io/badge/UI-简体中文%20%7C%20English-7a4356)

</div>

---

## 简介

TI UETOOLS 把 UE4 / UE5 游戏资源处理与汉化流程收进了一个窗口：从在游戏里找 PAK 密钥，到把翻译好的文本重新写回包、绕开签名校验，整条链路都在可视化面板里完成。路径填一次就记住，耗时任务有进度条，命令与日志直接显示在窗口底部。

- 单文件绿色版，双击即用；免安装、免注册表写入，删掉目录即卸载。
- 简体中文 / English 双语，黑 / 白 / 粉三套主题。
- 当前版本 **V1.5.0**（2026-12-18）。

## 下载与安装

1. 打开 [Releases](https://github.com/woqispace/TI-ToolBox/releases)，下载最新版 `TI_UETOOLS_V1.5.0_Setup.exe`（或 `.zip` 源码包）。
2. 双击安装包，按向导选择安装目录（默认 `...\TI UETOOLS`）完成安装。
3. 首次启动会自动弹出「使用说明」和「更新日志」；之后只在新版本时弹出。
4. 也可以只下载单文件 `TI UETOOLS.exe` 放到任意目录，双击运行。

**运行环境**：Windows 10 / 11（x64），需要 WebView2 运行时（Win11 自带；Win10 多数已随 Edge 安装）。

校验：发布页附 `.sha256`，下载后可执行 `certutil -hashfile TI_UETOOLS_V1.5.0_Setup.exe SHA256` 对比。

## 功能一览

侧栏 8 个面板：**资产 / AES 提取 / 文本 / 绕签名 / PAK / FMODEL / DUMP / 工作流**。

| 面板 | 能做什么 |
|---|---|
| **资产** | 资产浏览（UAssetGUI 浏览 / 导出 `.uasset` 与属性树）；`JSON ⇄ uasset` 双向转换（整目录批量）；**KissE** 批量抽取蓝图文本并写回（写回前自动备份，UAssetGUI 校验 Unicode 字节码）；资产目录浏览与 `.locres` 直接查看；快速切换 mapping 与 UE 版本 |
| **AES 提取** | 扫 exe（滑动窗口 32 字节常量）· 扫代码（反汇编 MOV/LEA 立即数）· **转储内存**（进程可写内存转储到 `<游戏目录>\mem`）· 扫内存（转储里找明文 key）· 扫文本（脚本/配置/文档里的 64 位十六进制串）· 解 DPAPI 缓存（支持附加熵）· 校验 key。命中后以 PAK 索引 SHA-1 验证真伪 |
| **文本** | 文本locres 导出 / 导入 / 由资产生成 / 检查 PAK 内 locres；字体转 `.ufont`；**本地文本定位**（SourceString / FText 位置、有 Key / 无 Key、索引并存、精准定位到 UAssetGUI）；**进程文本定位**（读进程内存 / 抓画面 OCR）；**AI文本翻译**（批量汉化 / 单串翻译 / 模型与提示词） |
| **绕签名** | 读 EXE 导入表列出候选宿主 DLL；自动 / 指定宿主生成代理 DLL，部署并追加 `-fileopenlog` 等启动参数，让未签名 PAK 可被加载；一键卸载还原 |
| **PAK** | 普通 PAK：repak 解包 / 打包；IoStore：retoc 解包 `.utoc` / `.ucas`、打包回 `.utoc / .ucas / .pak`；加密包填 AES 密钥即可 |
| **FMODEL** | 检测 FModel 路径，配置并快速切换 mapping / UE 版本，一键启动 |
| **DUMP** | 检测并启动 jmap_dumper：注入后采集 UE 反射信息，生成 `.jmap` / `.usmap` |
| **工作流** | 把整条汉化链拆成可点击的步骤：UTOC 汉化流（22 步）与正常汉化流（5 步）——检测 AES → Dumper-7 导出 usmap → 解包 UTOC → FModel 查看 → 替换字体 → 导出 / 检测 locres → 扫描资产文本 → UAssetGUI 汉化 → 生成翻译 CSV → 封装 locres / 字体 → 重新打包 → 投放 |

### 细节

- **AI 文本翻译**：支持 CSV、JSON、文本列表、定位导出目录；可编辑译风、导入导出固定译名（术语对照库）、自动检查占位符与译名、支持重试与续译；支持 5 家模型供应商（DeepSeek / OpenAI / Anthropic / Gemini / 智谱）。
- **进度可视化**：扫 exe / 扫内存 / 转储内存 / 索引重建 / AI 翻译 / KissE 抽取回写等耗时任务都带进度条、百分比、已用时与预计剩余。
- **快捷键**（设置 → 快捷键 可改键）：长按 `Tab` 呼出工具轮盘、双击 `Tab` 回主页、长按 `~` 呼出当前工具的子功能轮盘、`Space` 点一下开始 / 长按 3 秒停止（防误触）。
- **路径历史与拖入**：输入框下拉显示历史路径；文件或文件夹可以直接拖进窗口对应输入框。
- **在线更新**：设置 → 版本 → 检查更新，直接读取 GitHub Release 最新安装包并静默安装；你的设置、索引与 output 会保留。

## 快速开始

1. 启动 `TI UETOOLS.exe`。
2. **AES 提取**：把游戏目录拖进「游戏目录」，点「开始」。命中的 key 自动收进「AES KEY」抽屉，后续各工具直接使用。
3. **PAK**：解包（`.pak` 走 repak，`.utoc / .ucas` 走 retoc）。
4. **文本**：文本定位 → AI 翻译 → 回写 locres；蓝图文本用「资产 → KissE」抽取与回写。
5. **PAK / 工作流**：重新打包；**绕签名**生成代理 DLL 并部署。
6. 进游戏验证。

## 数据与目录

| 位置 | 用途 |
|---|---|
| `TI UETOOLS.exe` | 主程序（单文件，内置运行时与工具） |
| `data\` | mapping、AESKEY 缓存、文本索引 `indexes\`、术语表、AI 提示词 |
| `output\` | 各工具的默认输出（解包、CSV、翻译结果等） |
| `cache\` | 临时缓存（可清理） |
| `settings.json` | 设置（改动后生成；删除即恢复默认） |
| `workspace\` / `_P\` | 工作流汉化工程目录 |

## 内置工具与开源致谢

- [FModel](https://github.com/4sval/FModel) — PAK / IoStore 资源浏览与导出
- [UAssetGUI](https://github.com/atenfyr/UAssetGUI) / [UAssetAPI](https://github.com/atenfyr/UAssetAPI) — uasset 查看、编辑与读写
- [repak](https://github.com/trumank/repak) — 普通 PAK 解包与打包
- [retoc](https://github.com/trumank/retoc) — IoStore 解包与打包
- [UnrealLocres](https://github.com/akintos/UnrealLocres) — locres 与 CSV 互转
- [jmap](https://github.com/trumank/jmap) — jmap / usmap 反射信息
- [Dumper-7](https://github.com/Encryqed/Dumper-7) — UE 反射信息采集
- [KissE / KismetEditor](https://github.com/SolicenTEAM/KismetEditor) — 蓝图字节码文本抽取与回写
- [AESDumpster](https://github.com/GHFear/AESDumpster) — AES 密钥扫描
- UnrealPak（Epic Games，随 Unreal Engine 提供）、LocCheck、LocUnion、LocMerge、STFinder、UEKeyHunter、raosig 等社区工具与脚本
- Node.js、Python、7-Zip 等运行时与组件

## 已知限制

- `retoc to-zen` 只处理已 cook 的 Zen 资产（`foo.uasset` + `foo.uexp` 分离）；单个 `.uasset` 会被跳过并给出提示。
- 未签名 PAK 依赖代理 DLL 注入启动参数，带反作弊或自定义启动器的游戏可能拦截。
- 密钥提取覆盖的加密方式有限：非标准魔数、二次加密的包需要手工分析。
- AI 文本翻译需要你自己的模型 API Key（在对应供应商面板里填写）。

## 反馈

- Issue：<https://github.com/woqispace/TI-ToolBox/issues>
- 提问时请附上：版本号（设置 → 版本）、面板输出框里的原始命令与报错、复现步骤。

## 免责声明

本工具面向自己拥有或已获授权的游戏与工程文件，仅用于个人学习、研究与本地化实践。使用本工具修改、打包或处理文件所产生的全部后果由使用者自行承担；程序按「现状」提供，不对完整性、数据安全及存档损坏、账号受限等损失作任何担保。

本工具不包含也不主张任何第三方工具的所有权；FModel、UAssetGUI、repak、retoc、jmap、Dumper-7、UnrealLocres、KissE、AESDumpster 等均由各自作者开发并保留全部权利，使用前请阅读对应项目的许可条款。

使用即表示已阅读并同意上述条款。
