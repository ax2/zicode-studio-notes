# ZiCode Studio Notes

独立的备忘应用，源码来自 [Studio Desktop e8bc495e](https://github.com/ax2/zicode-studio-desktop/tree/e8bc495e)。包含 React 编辑器、笔记本、搜索、标签、回收站和 Rust 文档模型、校验、移动历史与 Markdown 文件读写。通过 Studio SDK 1.0 和 NotesGatewayLike 对接不同宿主。

## 开发

使用 Bun 1.4.3 和 Node.js 22，原生调试还需 Rust stable 和系统编译工具。

```powershell
bun install --frozen-lockfile
bun run dev
# 或运行 Rust 持久化模式
bun run dev:native
```

打开终端输出的本机地址，选择示例笔记或新建笔记，编辑 Markdown 并切换预览。内存模式刷新即重置笔记，原生模式将调试快照保存在 .cache/dev-notes/studio-notes-dev.sqlite3，设置 STUDIO_NOTES_DEV_DIR 可切换专用目录。两个模式的草稿恢复和布局偏好使用浏览器本地存储。只使用示例数据，不要指定正式工作区。

原生调试使用相同的文档校验和 Markdown 序列化模块。每次修改带版本校验，整个调试快照单次请求上限为 4 MiB。桌面端保留生产笔记库、云同步、托盘、附件、网页采集、AI、关联索引、完整备份与恢复。调试宿主不连接这些服务。独立环境支持 Markdown 导入和单篇导出。

## 测试与发布

```powershell
bun run verify
bun run test:native
bun run smoke:native
```

`bun run smoke:native` 会同时启动两份原生调试宿主，使用不同端口和独立的临时目录。脚本用相同的笔记 ID 写入不同正文，验证跨端口读写被拒绝，再重启检查移动历史、回收站恢复和版本冲突。检查结束后自动清理临时目录。

更新 package.json 版本，先推送 main，再单独推送对应的 vX.Y.Z 标签。Windows CI 验证前端、原生模块和重启读写后发布 studio-notes.json。发布包仅含 src 中的应用与测试、两份 CSS、中文词条和四份 Rust 源码。SDK 副本、调试宿主和测试数据均不随快照导入桌面。

桌面端每六小时检查一次新版本，也可在 Actions 运行 Upgrade Studio notes。校验通过后自动创建升级 PR。升级 SDK 时同步 sdk/index.ts、sdk/package.json 与使用的共享界面模块。

桌面仓库按锁文件在构建时恢复应用。定时任务会合并同批发布的升级，所有检查通过后自动合并 PR。标签发布要求工作树干净，包小于 8 MiB 且最多 500 个文件。详见[交付流程](https://github.com/ax2/zicode-studio-desktop/blob/main/docs/studio-apps.md)。
