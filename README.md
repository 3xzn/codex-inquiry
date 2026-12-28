# 问学 · Codex 只读接续样机

2026-12-28 · 本地隔离试验 · Windows · Node 24 · codex-cli 0.180.0-alpha.5.1

本人在求索模式里追问一处解释。换到 Codex 后，能否只带上本人这次许可的问题、解释、判断和教法，同时保留当前意向的优先地位？本仓库验证这一步。

## 组成

- [插件清单](plugins/inquiry/.codex-plugin/plugin.json)与[本地目录](.agents/plugins/marketplace.json)供 Codex CLI 加载，布局参考 [OpenAI 插件打包说明](https://developers.openai.com/plugins/build/plugins)。
- [问学技能](plugins/inquiry/skills/inquiry/SKILL.md)说明如何使用一次许可。读取工具没有数据库路径参数。未授权时仅凭本轮对话继续，不能代用户确认、写入画像或发送反馈。
- 现有问学插件掌握教学记录、身份和交付。它按许可在同一份临时第 7 版库中只读查询。Core 仍负责引用、原始判断、授权和事务。未开新学习库，也没有后台服务。
- [试验装配](test/offer.mjs)用每次新建的 Windows 命名管道把单次结果交给子进程。仅用于本机合成数据，临时管道名不能替代正式的用户身份、端点认证和权限管理。不要对个人资料使用。

## 复跑

将 INQUIRY_PLUGIN_DIR 指向本地问学插件仓库，INQUIRY_CORE_DIR 指向内核仓库。运行以下命令。

~~~powershell
node test/local.mjs
~~~

测试创建隔离 CODEX_HOME，实际安装插件、核对启用状态，并通过应用服务器的 skills/list 定位技能。随后执行该安装副本的读取脚本，最后移除测试用临时目录。

用例验证旧授权在画像更正后不会读取替代内容，重新许可才可读取新条目。本人不理解解释不会得到对整条回答的认可结论。未许可材料、内部编号和整库路径均不返回。读取不消耗 DSH 待发反馈，许可不可重放，撤权后拒绝。

当前尚未在真实 Codex 对话中运行模型、注册个人插件、长期连接 DSH，也未把这条试验路径用于个人数据。没有验证 Codex 的写入、自动反思或跨端送达。
