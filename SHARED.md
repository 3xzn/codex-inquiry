# 共享求索 · 0.4

同一台 Windows 电脑、同一个学习者、一份新建的学习库。每个配对目录对应一项连续的学习活动。不同课程或使用者需要隔离时，分别创建目录。

## 从哪里进入

| 入口 | 需要什么 | 使用方式 |
| --- | --- | --- |
| 求索模式.cmd | 已登录的 Codex CLI 和 Node 24 | 打开本地页面，直接输入问题。显示近期对话、本人自述和助手观察，可点击复盘与采纳 |
| DSH 求索模式.cmd | 下文配置的独立 DSH 网页环境 | 进入求索模式，直接接着讨论。必要时单独登录模型账号 |
| Codex 求索终端.cmd | 已安装本插件并审阅钩子的 Codex CLI | 打开已连接该库的终端会话，从第一句起接续 |

普通 Codex 对话和原 DSH 桌面配置不会自动切到此库。独立网页无需先安装 Codex 插件。

关闭对应的终端窗口或按 Ctrl+C 可结束本地服务。刷新或重开页面会从库中恢复近期对话。浏览器中的本地地址含有临时访问凭据，不要转发。关闭页面不会删除学习记录。

## 新建配对目录

在 codex-inquiry 根目录运行以下 PowerShell。将两个示例路径分别替换成一个**不存在**的目录和可信的 dsh-inquiry 1.6.2 源码。需要 Node 24、可用的 dsh 命令与 Codex CLI。所有安装动作限于新目录。

~~~powershell
$space = 'D:\Study\新求索'
$source = 'D:\Sources\dsh-inquiry'
node shared/pair.mjs $space $source
if ($LASTEXITCODE) { throw '创建失败，请勿继续' }
$previous = $env:DSH_HOME
try {
  $env:DSH_HOME = Join-Path $space 'dsh-home'
  dsh inquiry-web --from-default-profile web --dump-config | Out-Null
  if ($LASTEXITCODE) { throw '无法创建全新网页配置' }
  dsh plugin --profile inquiry-web add "link:$space/dsh-inquiry" --offline
  if ($LASTEXITCODE) { throw '安装失败' }
  dsh inquiry-web --dump-config | Select-String 'dsh-inquiry'
} finally {
  $env:DSH_HOME = $previous
}
~~~

仅在新目录使用初始化命令。现有配置不要再次运行 --from-default-profile。不要把生成的配对包安装到已有的个人 DSH 配置中。配对包指向固定的新库路径，移动目录、移除标记、替换数据库或软件版本不匹配会导致入口不可用。配对目录包含本机可执行代码和私人学习材料，不应作为源码分享。协作者请各自创建新目录。

## 接续的语义

- 每次本人发言时，从共享库重新读取最近三轮完整问答、当前画像和有适用条件及效果的教学案例。新线程不会带入另一个宿主的完整聊天历史。页面每四秒检查一次更新。
- 问答在最终回复完成后一起提交。工具中间步骤、子代理、后台任务与未完成回答均不应独立成为学习者发言。相同问句再次出现仍是新的一轮。
- 只在本人明确要求时记录自述。更正指向旧条目的标识，保留原始出处。本人临时想听完整答案不会修改长期偏好。
- 收课复盘或点击复盘可生成带引文的教学观察。草稿留在原会话，须在原端明确采纳后才能在另一端读到。另一端有新对话时不能采纳旧草稿。采纳保留助手来源和对应事件标识，不生成理解或认可判断。
- 共享适配器使用原问学 1.6.2 的第六版教学记录、画像接口和 SQLite 事务。数据库中的 inquiry_room 标记只用于核验配对，没有增加新的理解对象类型。未把这份新库升级为 Core 第七版试验库。原有 Core 兼容及判断验证仍由 test/local.mjs 独立覆盖。
- 配对包关闭了 DSH 的后台反思和整理调度，避免同一对话重复整理。两端采用相同的复盘与采纳规则。暂停只作用于共享接续，不能阻止宿主自身保存聊天或调用其他工具。
- 数据库保存在 data/learn.db，采用本机明文存储。页面只监听本机，使用随机地址令牌、来源校验与仅文本渲染。对话时会将问题及选取的材料送入本机已登录的 Codex CLI，模型为 GPT-6.3 Astra，消耗账号额度。页面不自动读取普通 Codex 会话或历史库。页面的偏好更新及采纳由本地完成。
- 同库共享范围是这一活动内的问答、画像、教学案例与已采纳观察。未实现跨设备同步、默认个人库迁移或第二读者网页事件接入。

## 复跑

先将 INQUIRY_PLUGIN_DIR 设为问学源码绝对路径，DSH_EXE 设为 DSH NEXT.exe 绝对路径。所有测试都创建临时库。带 --live 的命令会向真实模型发送内置的虚构案例并消耗额度。

~~~powershell
node --test test/*.test.mjs
node test/page.mjs
node test/shared.mjs
node test/page.mjs --live
node test/shared.mjs --live
~~~

2026-12-28，Windows、Node 24.22.3、Codex CLI 0.180.0-alpha.5.1。页面测试检查了无凭据拒绝、跨来源拒绝、真实回答回读、跨连接更新、旧草稿与画像更正冲突、重启恢复。

跨宿主验证使用安装包中的 DSH Cordis、真实插件预设、教学工具和消息事件。测试向宿主提供虚构的本人输入。Codex 侧在临时 CODEX_HOME 安装插件，将命令和脚本逐一与本仓库对照后才在自动化进程中跳过钩子信任弹窗。CLI 的本地测试提供方负责把问学上下文及测试题交给独立的已登录 Codex 调用，返回真实 GPT 回复供原线程完成。DSH 侧也由 GPT 生成回答，未使用个人 DSH 账号。测试覆盖宿主事件、模型、存储及回读，未模拟两套桌面界面的鼠标操作。
