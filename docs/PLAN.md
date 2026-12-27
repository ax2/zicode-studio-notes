# 备忘开发计划

[实时 Issue](https://github.com/ax2/zicode-studio-notes/issues) · [开放 PR](https://github.com/ax2/zicode-studio-notes/pulls) · [仓库里程碑](https://github.com/ax2/zicode-studio-notes/milestones) · [Project #4](https://github.com/users/ax2/projects/4) · [跨机交接](HANDOFF.md)

本仓维护本地笔记、编辑器、阅读、导入、搜索、双链、冲突与草稿恢复。桌面负责工作区接入、文件授权、WebDAV 凭据及系统级恢复。

## 开发顺序

1. **编辑与双链**　复核 [#149](https://github.com/ax2/zicode-studio-notes/issues/149) 带括号、下划线的标题和跳转。验证输入法、快捷键、补全后连续输入、重复标题和索引容量提示。
2. **导入**　覆盖 Joplin 和 JEX、印象笔记 ENEX、Markdown 文件夹、HTML。对照任务状态、日期、链接目标、代码、引用、词间空格和失败定位。
3. **阅读与恢复**　检查长文搜索上下文、目录遮挡、多窗口冲突副本和草稿预览。日常阅读按需加载，避免引入仅供桌面的采集流程。
4. **跨设备一致性**　保留真实 WebDAV、坚果云条件写入和恢复码换机验证。Windows 跨版本恢复需另有明确安排。

## 工作清单

以下为 2026-12-27 的交接快照。接手时先查看[按最近更新排序的开放事项](https://github.com/ax2/zicode-studio-notes/issues?q=is%3Aissue+is%3Aopen+sort%3Aupdated-desc)。保留每项的验收要求、原始评论和 GitHub 依赖。

| Issue | 工作内容 | 交接时状态 |
| --- | --- | --- |
| [#1](https://github.com/ax2/zicode-studio-notes/issues/1) | 笔记：稳定编辑与可靠云同步路线图 | 受阻 |
| [#92](https://github.com/ax2/zicode-studio-notes/issues/92) | 替换已有双链标题时补全会多写右括号，原别名变成正文 | 待验证 |
| [#94](https://github.com/ax2/zicode-studio-notes/issues/94) | 导入 Windows Markdown 目录与 JEX 时，代码块里的链接被改写，后文的真实链接反而失效 | 待验证 |
| [#96](https://github.com/ax2/zicode-studio-notes/issues/96) | 导入 Joplin 待办时保留勾选状态、截止时间和完成时间 | 待验证 |
| [#98](https://github.com/ax2/zicode-studio-notes/issues/98) | 印象笔记正文中常见的命名字符会让整份 ENEX 无法预览 | 待验证 |
| [#101](https://github.com/ax2/zicode-studio-notes/issues/101) | 导入 Markdown 目录后，带括号或尖括号包裹的相对路径无法跳转到笔记 | 待验证 |
| [#104](https://github.com/ax2/zicode-studio-notes/issues/104) | 导入 Joplin 时无效创建和修改日期被误存为下月，覆盖了包中有效的备用时间 | 待验证 |
| [#106](https://github.com/ax2/zicode-studio-notes/issues/106) | 导入笔记时标题或标签超过限制，只提示文件过大或笔记库损坏，无法定位出错记录 | 待验证 |
| [#108](https://github.com/ax2/zicode-studio-notes/issues/108) | 导入网页、Joplin HTML 和印象笔记时，年份、比较符和已划掉的内容在预览里改变含义 | 待验证 |
| [#110](https://github.com/ax2/zicode-studio-notes/issues/110) | 窄窗阅读时已收起的目录按钮会覆盖正文并截走笔记链接的点击 | 待验证 |
| [#112](https://github.com/ax2/zicode-studio-notes/issues/112) | 导入网页、Joplin HTML 和印象笔记时保留引文与作者正文的边界 | 待验证 |
| [#114](https://github.com/ax2/zicode-studio-notes/issues/114) | 另一个窗口处理冲突草稿后，原窗口刷新本地恢复列表仍显示旧副本 | 待验证 |
| [#116](https://github.com/ax2/zicode-studio-notes/issues/116) | 在本地恢复列表中先查看草稿原文，分清同名副本 | 待验证 |
| [#119](https://github.com/ax2/zicode-studio-notes/issues/119) | 让独立备忘启动时只加载本地编辑所需的代码，分开桌面宿主初始化 | 待验证 |
| [#122](https://github.com/ax2/zicode-studio-notes/issues/122) | 导入网页、Joplin HTML 和印象笔记时保留强调文字、链接两侧的词间空格 | 待验证 |
| [#124](https://github.com/ax2/zicode-studio-notes/issues/124) | 预览含反引号的行内代码时保留示例原文，避免把示例链接变成可点击内容 | 待验证 |
| [#126](https://github.com/ax2/zicode-studio-notes/issues/126) | 导入网页、Joplin HTML 与 ENEX 时保留行内代码首尾的反引号 | 待验证 |
| [#128](https://github.com/ax2/zicode-studio-notes/issues/128) | 批量导入 Joplin HTML 和印象笔记时，摘要丢失代码或被链接地址占满 | 待验证 |
| [#130](https://github.com/ax2/zicode-studio-notes/issues/130) | 搜索长笔记时显示命中上下文，准确标出代码和混合语言中的匹配词 | 待验证 |
| [#132](https://github.com/ax2/zicode-studio-notes/issues/132) | 导入 Markdown 文件夹或 Joplin 笔记时，单独的反引号会让后续真实链接失效 | 待验证 |
| [#134](https://github.com/ax2/zicode-studio-notes/issues/134) | 粘贴富文本代码时保留换行和反引号，排除隐藏文字与样式内容 | 待验证 |
| [#136](https://github.com/ax2/zicode-studio-notes/issues/136) | 从 HTML、Joplin 和印象笔记导入高亮代码时，保留分行并排除隐藏行号 | 待验证 |
| [#137](https://github.com/ax2/zicode-studio-notes/issues/137) | 当标题索引超过容量时，双链提示应区分无法核对和目标不存在 | 待验证 |
| [#140](https://github.com/ax2/zicode-studio-notes/issues/140) | 粘贴富文本正文时保留词间空格、年份和行首加减号 | 待验证 |
| [#142](https://github.com/ax2/zicode-studio-notes/issues/142) | 粘贴网页清单时避免子项或隐藏复选框误勾上级任务，保留步骤编号 | 待验证 |
| [#144](https://github.com/ax2/zicode-studio-notes/issues/144) | 阅读笔记时保留单独反引号和 Windows 路径后面的双链入口 | 待验证 |
| [#145](https://github.com/ax2/zicode-studio-notes/issues/145) | 独立备忘日常阅读不加载仅供桌面的网页采集表单 | 待验证 |
| [#147](https://github.com/ax2/zicode-studio-notes/issues/147) | 双链补全和格式快捷键后立刻输入或移动光标，文字会落在错误位置 | 待验证 |
| [#149](https://github.com/ax2/zicode-studio-notes/issues/149) | 阅读手写或导入的双链时，括号会截断标题并误跳到另一篇笔记，下划线会被当成强调 | 待验证 |
| [#151](https://github.com/ax2/zicode-studio-notes/issues/151) | 移动笔记时显示完整目标路径，区分不同层级下的同名笔记本 | 开发中 |

## 与桌面的边界

按本仓的编号里程碑和实际验收排期。旧里程碑即使与桌面同名也仅用于追溯本仓计划。独立应用和 SDK 自行发布，桌面只集成 GitHub 最新稳定源包。草稿、工作分支和未发布的主线提交留在各自仓库。

- [桌面 #25 · WebDAV 双设备同步](https://github.com/ax2/zicode-studio-desktop/issues/25)
- [桌面 #1482 · 坚果云条件写入](https://github.com/ax2/zicode-studio-desktop/issues/1482)
- [桌面 #1592 · 跨版本升级和恢复](https://github.com/ax2/zicode-studio-desktop/issues/1592)
