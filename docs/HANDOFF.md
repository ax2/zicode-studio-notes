# 备忘跨机交接

[开发计划](PLAN.md) · [调试与架构说明](../README.md) · [稳定版本](https://github.com/ax2/zicode-studio-notes/releases/latest) · [构建记录](https://github.com/ax2/zicode-studio-notes/actions/workflows/release.yml)

## 从哪里开始

2026-12-27 核对的正式版本为 [v0.1.6](https://github.com/ax2/zicode-studio-notes/releases/tag/v0.1.6)，发布提交 [f3bf44c737](https://github.com/ax2/zicode-studio-notes/commit/f3bf44c737bbbb896b256565aeab4cc79491c161)。新开发先获取远端 main，再确认对应 Issue 和 PR 的最新提交。复现已发布版本时使用标签。

建议单独开一个备忘独立会话。只改本仓，先读 [AGENTS.md](../AGENTS.md) 和 [计划](PLAN.md)。从 [Project #4](https://github.com/users/ax2/projects/4) 按 Repository 筛选 ax2/zicode-studio-notes，核对模块、负责会话、优先级与依赖。无需复制另一台机器的会话、开发缓存或整套桌面仓库。

## Windows 独立启动

准备 Git、GitHub CLI、Node.js 22.13 或更高的 22.x 版本及 Bun 1.4.3。原生调试还需要 Rust stable 与 Visual Studio C++ 构建工具。首次安装需要联网。以下命令适用于空目录。

~~~powershell
git clone --config core.longpaths=true https://github.com/ax2/zicode-studio-notes.git
Set-Location -LiteralPath .\zicode-studio-notes
git status --short --branch
gh issue list -R ax2/zicode-studio-notes --state open --limit 100
gh pr list -R ax2/zicode-studio-notes --state open --limit 100
bun install --frozen-lockfile
bun run dev --port 5193 --strictPort
~~~

若已有检出，先查看本地差异、当前分支和上游，执行 `git fetch origin` 后再选择工作分支。不要覆盖未推送提交。开发入口为 `src/`、`native/` 与 `dev/`。默认访问 [127.0.0.1:5193](http://127.0.0.1:5193/)，以终端实际地址为准。

## 最小验证

使用合成 Markdown、JEX 或 ENEX 样本预览导入，检查代码块不改写、链接可达、任务状态保留。再用两个窗口复核草稿冲突与重启恢复。

草稿 PR 有多级开发分支依赖，单个分支不能代表所有改动。先核对每条 PR 的目标分支，按上游到下游的顺序复核。勿直接对个人笔记库做导入、清理或同步测试。

结束调试后按改动范围运行以下检查，记录实际使用的提交、测试数据类型和仍未覆盖的场景。单独运行原生调试可用 `bun run dev:native`。

~~~powershell
bun run verify
bun run test:native
bun run smoke:native
~~~

## 在途分支

下表仅供 2026-12-27 定位分支。先[刷新 PR 列表](https://github.com/ax2/zicode-studio-notes/pulls)，再查看头提交、目标分支、检查与评审结果。目标是其他 PR 时先核对其上游，保留原有分支关系。未合并的改动不随普通 main 检出自动出现。

| PR | 状态 | 开发分支 | 目标 | 头提交 |
| --- | --- | --- | --- | --- |
| [#37](https://github.com/ax2/zicode-studio-notes/pull/37) | 草稿 | codex/notes-library-import | codex/notes-markdown-roundtrip | 74acc69d3 |
| [#41](https://github.com/ax2/zicode-studio-notes/pull/41) | 草稿 | codex/notes-portable-files | [#37](https://github.com/ax2/zicode-studio-notes/pull/37) | a9a6267f2 |
| [#47](https://github.com/ax2/zicode-studio-notes/pull/47) | 草稿 | codex/notes-transfer-guards | [#41](https://github.com/ax2/zicode-studio-notes/pull/41) | b154ab76a |
| [#52](https://github.com/ax2/zicode-studio-notes/pull/52) | 草稿 | codex/notes-import-targets | [#47](https://github.com/ax2/zicode-studio-notes/pull/47) | 5dc546b22 |
| [#56](https://github.com/ax2/zicode-studio-notes/pull/56) | 草稿 | codex/notes-title-limits | [#52](https://github.com/ax2/zicode-studio-notes/pull/52) | d12a18c44 |
| [#62](https://github.com/ax2/zicode-studio-notes/pull/62) | 草稿 | codex/notes-tag-editing | [#56](https://github.com/ax2/zicode-studio-notes/pull/56) | bb0bc9df1 |
| [#64](https://github.com/ax2/zicode-studio-notes/pull/64) | 草稿 | codex/notes-size-limits | [#62](https://github.com/ax2/zicode-studio-notes/pull/62) | 63bbefbf9 |
| [#66](https://github.com/ax2/zicode-studio-notes/pull/66) | 草稿 | codex/notes-import-on-demand | [#64](https://github.com/ax2/zicode-studio-notes/pull/64) | 318d9944c |
| [#69](https://github.com/ax2/zicode-studio-notes/pull/69) | 草稿 | codex/notes-wiki-targets | [#66](https://github.com/ax2/zicode-studio-notes/pull/66) | 36f96cc34 |
| [#71](https://github.com/ax2/zicode-studio-notes/pull/71) | 草稿 | codex/notes-wiki-completion | [#69](https://github.com/ax2/zicode-studio-notes/pull/69) | 38d014da1 |
| [#73](https://github.com/ax2/zicode-studio-notes/pull/73) | 草稿 | codex/notes-joplin-html | [#71](https://github.com/ax2/zicode-studio-notes/pull/71) | cbd29be5f |
| [#75](https://github.com/ax2/zicode-studio-notes/pull/75) | 草稿 | codex/notes-import-tables | [#73](https://github.com/ax2/zicode-studio-notes/pull/73) | e2f0b588f |
| [#77](https://github.com/ax2/zicode-studio-notes/pull/77) | 草稿 | codex/notes-preformatted-import | [#75](https://github.com/ax2/zicode-studio-notes/pull/75) | e96c51940 |
| [#80](https://github.com/ax2/zicode-studio-notes/pull/80) | 草稿 | codex/notes-import-lists | [#77](https://github.com/ax2/zicode-studio-notes/pull/77) | 25b3cbe37 |
| [#84](https://github.com/ax2/zicode-studio-notes/pull/84) | 草稿 | codex/notes-outline-navigation | [#80](https://github.com/ax2/zicode-studio-notes/pull/80) | 357dd0209 |
| [#86](https://github.com/ax2/zicode-studio-notes/pull/86) | 草稿 | codex/notes-import-messages | [#84](https://github.com/ax2/zicode-studio-notes/pull/84) | a0208e6f6 |
| [#88](https://github.com/ax2/zicode-studio-notes/pull/88) | 草稿 | codex/notes-language-session | [#86](https://github.com/ax2/zicode-studio-notes/pull/86) | d198a84a2 |
| [#91](https://github.com/ax2/zicode-studio-notes/pull/91) | 草稿 | codex/notes-link-pages | [#88](https://github.com/ax2/zicode-studio-notes/pull/88) | 2c8e6d876 |
| [#93](https://github.com/ax2/zicode-studio-notes/pull/93) | 草稿 | codex/notes-edit-wikilinks | main | a9ea569e4 |
| [#95](https://github.com/ax2/zicode-studio-notes/pull/95) | 草稿 | codex/notes-import-code-blocks | [#93](https://github.com/ax2/zicode-studio-notes/pull/93) | 9444b77ee |
| [#97](https://github.com/ax2/zicode-studio-notes/pull/97) | 草稿 | codex/notes-joplin-todos | main | a4d99729e |
| [#100](https://github.com/ax2/zicode-studio-notes/pull/100) | 草稿 | codex/notes-enex-characters | main | 6780379bc |
| [#103](https://github.com/ax2/zicode-studio-notes/pull/103) | 草稿 | codex/notes-markdown-file-links | [#95](https://github.com/ax2/zicode-studio-notes/pull/95) | f69714240 |
| [#105](https://github.com/ax2/zicode-studio-notes/pull/105) | 草稿 | codex/notes-joplin-calendar | [#97](https://github.com/ax2/zicode-studio-notes/pull/97) | 60dc99a88 |
| [#107](https://github.com/ax2/zicode-studio-notes/pull/107) | 草稿 | codex/notes-import-field-errors | main | 2833efcdc |
| [#109](https://github.com/ax2/zicode-studio-notes/pull/109) | 草稿 | codex/notes-import-literal-prose | main | 9164fa609 |
| [#111](https://github.com/ax2/zicode-studio-notes/pull/111) | 草稿 | codex/notes-outline-rail | main | 7defcef03 |
| [#113](https://github.com/ax2/zicode-studio-notes/pull/113) | 草稿 | codex/notes-import-quotations | [#109](https://github.com/ax2/zicode-studio-notes/pull/109) | c87d3efd5 |
| [#115](https://github.com/ax2/zicode-studio-notes/pull/115) | 草稿 | codex/notes-refresh-recovered-drafts | main | 1036056c7 |
| [#117](https://github.com/ax2/zicode-studio-notes/pull/117) | 草稿 | codex/notes-recovery-preview | [#115](https://github.com/ax2/zicode-studio-notes/pull/115) | 6592962d5 |
| [#121](https://github.com/ax2/zicode-studio-notes/pull/121) | 草稿 | codex/notes-standalone-entry | main | a6fef5513 |
| [#123](https://github.com/ax2/zicode-studio-notes/pull/123) | 草稿 | codex/notes-import-inline-spacing | [#113](https://github.com/ax2/zicode-studio-notes/pull/113) | df9cc3186 |
| [#125](https://github.com/ax2/zicode-studio-notes/pull/125) | 草稿 | codex/notes-inline-code-preview | [#121](https://github.com/ax2/zicode-studio-notes/pull/121) | a6f7f93d7 |
| [#127](https://github.com/ax2/zicode-studio-notes/pull/127) | 草稿 | codex/notes-import-code-padding | [#123](https://github.com/ax2/zicode-studio-notes/pull/123) | cc459fb48 |
| [#129](https://github.com/ax2/zicode-studio-notes/pull/129) | 草稿 | codex/notes-import-readable-snippets | [#105](https://github.com/ax2/zicode-studio-notes/pull/105) | 06b8af7f0 |
| [#131](https://github.com/ax2/zicode-studio-notes/pull/131) | 草稿 | codex/notes-search-match-excerpts | [#121](https://github.com/ax2/zicode-studio-notes/pull/121) | 5e51fa97f |
| [#133](https://github.com/ax2/zicode-studio-notes/pull/133) | 草稿 | codex/notes-import-inline-boundaries | [#103](https://github.com/ax2/zicode-studio-notes/pull/103) | 137794dc3 |
| [#135](https://github.com/ax2/zicode-studio-notes/pull/135) | 草稿 | codex/notes-paste-code-content | [#125](https://github.com/ax2/zicode-studio-notes/pull/125) | 7ece7fde1 |
| [#138](https://github.com/ax2/zicode-studio-notes/pull/138) | 草稿 | codex/notes-import-highlighted-code | [#127](https://github.com/ax2/zicode-studio-notes/pull/127) | f5aa454f4 |
| [#139](https://github.com/ax2/zicode-studio-notes/pull/139) | 草稿 | codex/notes-link-index-unavailable | main | 54b86f972 |
| [#141](https://github.com/ax2/zicode-studio-notes/pull/141) | 草稿 | codex/notes-paste-prose-boundaries | [#135](https://github.com/ax2/zicode-studio-notes/pull/135) | a83c40dc3 |
| [#143](https://github.com/ax2/zicode-studio-notes/pull/143) | 草稿 | codex/notes-paste-task-ownership | [#141](https://github.com/ax2/zicode-studio-notes/pull/141) | dfe307dfd |
| [#146](https://github.com/ax2/zicode-studio-notes/pull/146) | 草稿 | codex/notes-reader-wiki-boundaries | [#133](https://github.com/ax2/zicode-studio-notes/pull/133) | 7b1e7436d |
| [#148](https://github.com/ax2/zicode-studio-notes/pull/148) | 草稿 | codex/notes-immediate-editor-selection | [#146](https://github.com/ax2/zicode-studio-notes/pull/146) | b60060f09 |
| [#150](https://github.com/ax2/zicode-studio-notes/pull/150) | 草稿 | codex/notes-wiki-title-characters | [#148](https://github.com/ax2/zicode-studio-notes/pull/148) | ee9218f2a |

## 完成交接

将改动、验证和限制记录到本仓对应 Issue，提交到自己的分支。日常开发保持当前版本。正式发布时按 [README](../README.md) 和发布工作流生成带版本与摘要的源包。桌面使用已发布版本，仓库间只交换稳定源包与公开协议。
