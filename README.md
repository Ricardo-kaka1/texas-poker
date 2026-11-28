# Texas Poker

德州扑克项目备份：八人联机版、旧单机版，以及开发记录和截图。仅使用娱乐筹码。

## 内容

- `poker-online/`：Cloudflare Worker + Durable Objects 联机版，包含八人俯视牌桌、单人训练、复盘、聊天礼物和自动化测试。
- `poker-site/dist/index.html`：旧单机版最新本地页面，直接在浏览器打开。
- `docs/development/`：开发截图、验收记录、改版前源文件备份与历史辅助脚本。历史脚本含旧路径，仅作存档。

## 运行联机版

需要 Node.js 22 或更新版本，以及 pnpm。

```sh
cd poker-online
pnpm install --frozen-lockfile
pnpm dev
```

打开 http://127.0.0.1:8787 。本地房间数据保存在该目录的 .wrangler 中，不提交到 GitHub。macOS 也可以在安装依赖后双击“启动本地牌桌.command”。

## 测试

```sh
cd poker-online
pnpm test
# 另一个终端保持 pnpm dev 运行后：
pnpm test:live
```

## 部署状态

原 Cloudflare 项目名为 ricardo-poker-online。此 GitHub 备份不会自动部署网站。此前记录的八人牌桌新版尚未完成线上更新；发布前仍须登录原账号并检查线上版本和绑定。详细说明见 poker-online/README.md 与 docs/development/release-2026-11-08/发布准备记录.md。

## 备份边界

本仓库保存 2026-11-28 的本地文件快照；原项目未被移动或修改。原单机版 .git 历史仍保留在原目录，本仓库保存其最新工作文件。未包含依赖目录、登录凭据、Cloudflare 本地房间数据库、旧平台托管元数据和重复压缩包。仅有本机绝对路径的历史文档保留原样。
