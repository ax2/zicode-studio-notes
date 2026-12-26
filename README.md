# ZiCode Studio Notes

独立的备忘应用，源码来自 [Studio Desktop e8bc495e](https://github.com/ax2/zicode-studio-desktop/tree/e8bc495e)。包含 React 编辑器、笔记本、搜索、标签、回收站和 Rust 文档模型、校验、移动历史与 Markdown 文件读写。通过 Studio SDK 1.0 和 NotesGatewayLike 对接不同宿主。

## 开发

备忘可在本仓库独立开发、测试和提 PR，无需启动桌面或其他子应用。使用 Bun 1.4.3 和 Node.js 22，原生调试还需 Rust stable 和系统编译工具。

```powershell
bun install --frozen-lockfile
# 内存模式
bun run dev --port 5193 --strictPort
# Rust 持久化模式
cargo build --locked --manifest-path native/Cargo.toml
bun run dev --mode native --port 5183 --strictPort
```

打开终端输出的本机地址，选择示例笔记或新建笔记，编辑 Markdown 并切换预览。建议为备忘保留上述端口。`--strictPort` 在端口被占用时退出，避免误用其他应用的地址。使用默认端口时也可运行 `bun run dev:native` 自动构建并启动原生模式。

内存模式刷新即重置笔记，原生模式将调试快照保存在 `.cache/dev-notes/studio-notes-dev.sqlite3`。并行启动多份原生实例时，请为每份实例分别设置 `STUDIO_NOTES_DEV_DIR` 和端口。两个模式的草稿恢复和布局偏好保存在浏览器本地，换端口后无法直接读取原端口的草稿。只使用示例数据，不要指定正式工作区。

原生调试使用相同的文档校验和 Markdown 序列化模块。每次修改带版本校验，整个调试快照单次请求上限为 4 MiB。桌面端保留生产笔记库、云同步、托盘、附件、网页采集、AI、关联索引、完整备份与恢复。调试宿主不连接这些服务。

## 导入与导出

在当前笔记的「更多操作」里复制 Markdown（Ctrl+Shift+C）或下载（Ctrl+Shift+D）。正文为空时这两个操作不可用。复制成功后才会提示，若浏览器拒绝访问剪贴板，可检查权限后重试。建议文件名会避开 Windows 保留名，长标题按完整字符截取，文件里的标题不受影响。

选中笔记本，在「数据管理」里导入 `.md` 或 `.markdown`，每次新增一篇副本。文件和解码后的 UTF-8 文本均以 1 MiB 为限，支持 UTF-8 和带 BOM 的 UTF-16。独立版导出的单篇 Markdown 即使改名，也能导回标题、标签和正文。旧版逐行标签仍可读取。普通文稿使用去掉扩展名的文件名作标题。无法完整识别的头部（包括桌面采集来源、其他 YAML 属性）原样保留在正文中。

单篇 TXT 和 HTML 也可以在「数据管理」里导入。选择 `.txt`、`.htm` 或 `.html`，先预览转换后的标题和正文，再选现有笔记本的完整路径或新建笔记本。TXT 保留正文和换行，网页在本机转换为 Markdown，保留常见标题、段落、列表、强调与普通网页链接。脚本、样式、控件和媒体不随文稿导入。文件及解码后文本均限 1 MiB，编码规则与 Markdown 一致。

批量迁移时，先在「数据管理」选来源，核对完整路径、笔记数、重复风险和未导入项目。展开笔记摘要，或在长清单中按路径和标题搜索。搜索和「只看冲突」只改变预览，确认会处理整批笔记。预览期间会暂停笔记侧栏和编辑器快捷键，可取消预览返回原笔记。

- **Joplin 笔记库** 支持常规未压缩 `.jex`，在内存读取，保留文本笔记、笔记本层级、标签、有效时间和可解析的包内笔记链接。不会解包到磁盘。附件、锁定、加密、已删除和无法处理的条目会提示。归档限 70 MiB、4,096 个成员，链接条目及扩展 tar 头不支持。
- **Markdown 文件夹** 选中的文件夹作为顶层笔记本，保留子目录层级。忽略隐藏项，提示非 Markdown 文件。识别相对文件链接和能唯一定位的 `[[目录/笔记|显示名]]`，代码示例和未匹配的引用保留原文。最多 4,096 个可见文件、64 MiB，Markdown 文件合计不超过 4 MiB。

- **印象笔记 / Evernote** 支持常规 `.enex` 文本导出，按文件名建立笔记本。保留多篇笔记的标题、标签、有效时间、任务勾选状态和可转换的正文。媒体和加密片段仅显示提示。文件及解码后的文本最多 8 MiB，最多 4,096 篇。导入时不获取外部文档，不解析自定义实体。

批量导入支持最多 32 层笔记本，单篇正文最多 1 MiB。含现有笔记和回收站在内的完整快照须低于 4 MiB 请求限制。确认前会重新核对源笔记与可能重复的现有笔记，若提示变化，请重新预览。相同路径下同名或正文完全相同且非空的笔记可以跳过，其余笔记按原目录建立副本。跳过的链接目标指向已有笔记。选择「全部另建副本」会生成新的 ID 和对应链接。两种方式都不会覆盖原件。

独立预览不会请求外部图片和本地附件，Markdown 中已有的图片引用仍可在编辑器和单篇导出中查看。带附件的完整迁移使用桌面端。打开内部链接或从快速访问选中深层笔记后，侧栏沿实际读取到的路径展开并显示目标。

独立调试时删除父笔记本，整个分支的笔记会移入回收站。逐篇恢复时会补齐该笔记缺少的上级笔记本，保留已经改名的目录。回收站按笔记列出条目，无法单独恢复空笔记本。旧调试快照如果只记录了原笔记本名称，恢复时会用该名称新建顶层笔记本。

## 测试与发布

```powershell
bun run verify
bun run test:native
bun run smoke:native
```

`bun run verify` 包含类型检查、前端测试、构建和打包。可用 `bun run test dev/offline-editor.test.tsx` 单独运行编辑器回归，模拟离线保存失败和另一窗口修改，检查重试时的冲突提示、草稿保留和附件链接恢复。附件链接使用合成数据。

`bun run test:native` 运行 Rust 单元测试。`bun run smoke:native` 先检查两个窗口同时首次打开空库时只生成一份示例，再用不同端口和独立的临时目录同时启动两份原生调试宿主。脚本验证跨端口读写被拒绝、移动历史和回收站恢复，再用同一资料库的两个客户端检查过期或缺少版本的写入被拒绝。批量导入另验预览只读、一次提交、过期拒绝、全部跳过无写入，以及重启后层级、正文、标签和链接一致。检查结束后自动清理临时目录。真实 WebDAV 双设备验收由[桌面 #25](https://github.com/ax2/zicode-studio-desktop/issues/25) 跟踪。

更新 package.json 版本，先推送 main，再单独推送对应的 vX.Y.Z 标签。Windows CI 验证前端、原生模块和重启读写后发布 studio-notes.json。发布包仅含 src 中的应用与测试、两份 CSS、中文词条和四份 Rust 源码。SDK 副本、调试宿主和测试数据均不随快照导入桌面。

桌面端定期检查新版本，也可在 Actions 运行 Upgrade Studio notes。每个子应用单独提交升级 PR。桌面构建按已合入的锁文件恢复指定版本，本仓开发分支和未合入的升级不会改变桌面发版内容。

修改调试宿主时只编辑本仓库的适配器。标签发布要求工作树干净，包小于 8 MiB 且最多 500 个文件。详见[交付流程](https://github.com/ax2/zicode-studio-desktop/blob/main/docs/studio-apps.md)。

## 单独运行和升级 SDK

在本仓库使用 Node 22、Bun 1.4.3、Git 和 curl。运行 `bun install --frozen-lockfile` 时从 [Studio SDK](https://github.com/ax2/zicode-studio-sdk) 的正式发布包按锁恢复，无需桌面源码或相邻工作目录。

- `bun run dev` 启动[内存模式](http://127.0.0.1:5193/)。在 `src/` 设置断点，开发宿主位于 `dev/`。
- `bun run dev:native` 启动[独立 Rust 服务](http://127.0.0.1:5183/)。服务只监听本机。按 Ctrl+C 停止。操作系统的窗口和授权仍需在桌面验收。
- 切换分支后可运行 `bun run sdk:restore`。通过 `bun run sdk:verify` 检查文件，通过 `bun run verify` 验证应用。首次离线恢复可用环境变量 `STUDIO_SDK_ARCHIVE` 指定对应版本的 `studio-sdk.json`。摘要和版本检查仍会执行。

[使用清单](studio-sdk.files.json)中的路径都由[版本锁](studio-sdk.lock.json)管理。请在 SDK 仓库修改共享模块，本地编辑会阻止覆盖。[自动升级](.github/workflows/studio-sdk.yml)每六小时检查正式版，兼容升级只修改 SDK 锁，检查通过后合并。应用包声明接口版本 `1.0.0`，不包含 SDK 源码。更新 SDK 不会发布应用或桌面安装包。
