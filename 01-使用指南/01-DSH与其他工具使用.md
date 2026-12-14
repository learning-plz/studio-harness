# 在 DeepSeek Harness（DSH）中使用

## 技能是怎么被发现的

本仓库的技能放在 `.dsh/skills/<name>/SKILL.md`。DSH 的本地技能提供者会按优先级扫描：

1. 项目级 `.dsh/skills`
2. 项目级 `.agents/skills`
3. 自定义目录（如配置）
4. 用户级 `~/.dsh/skills`
5. 用户级 `~/.agents/skills`

项目根是最近的含 `.git` 的祖先目录；没有 `.git` 时使用当前工作目录。因此：

- 在 DSH 中把本仓库作为工作目录打开，技能会自动出现，不需要重启或改 profile。
- 如果你准备在多层子目录里工作，建议先在仓库根执行 `git init`，让 DSH 稳定地把仓库根认作项目根。
- 技能文件有 YAML frontmatter：`name`（必须和目录同名、kebab-case）、`description`（模型可见的目录条目里唯一的路由信息，要写清触发条件，不超过 500 字符）、可选 `whenToUse`（人看技能列表时的使用指引）。`SKILL.md` 正文按需加载；配套 `references/` 也只在用到时读。
- 技能内部引用约定：`references/...` 相对技能自身目录；`03-工具/`、`02-文档模板/`、`tokens/` 等相对项目根；跨技能引用写完整路径 `.dsh/skills/<name>/references/<file>`（与 `AGENTS.md` 一致）。

本仓库的 7 个技能：

| Skill | 什么时候加载 |
|---|---|
| `studio-harness` | 完整设计项目、整体改版、需要多阶段流程 |
| `design-brief` | brief 含糊、项目开始、需要明确受众/目标/约束 |
| `direction-explorer` | 需要 3 个视觉方向/风格比较 |
| `design-system` | 建立/更新 DESIGN.md、tokens、检查冲突 |
| `visual-verify` | 需要真实截图、状态检查、可访问性基线、确定性检查 |
| `design-critique` | 独立评审、只读诊断、评审轮次 |
| `portfolio-case-study` | 作品集案例、作业复盘、比赛材料 |

## 推荐的使用节奏

### 新项目

1. 新开一个 DSH 会话，工作目录指向本仓库（或把本仓库复制一份作为新项目）。
2. 第一句话给上下文，不必把所有细节一次说完；Agent 会先做 brief。
3. 在「方向选择」时，亲自看图/对比页并给出选择。可以授权它直接推荐，但最好至少看一眼理由与风险。
4. 实现阶段允许 Agent 自己跑 `visual-verify` 和工具，但评审必须另起一个独立子会话。
5. 交付前看 `critiques/` 里的未解决问题，再决定是否接受。

### 独立评审（重要）

在 DSH 中，用 `subagent` 启动一个**新的**子代理，只把事实文件交给它。不要把生成者的解释、上一轮分数或「这次做得不错」写进它的 prompt。一个可复用的评审 prompt 在 `.dsh/skills/studio-harness/references/评审者提示词模板.md`。

示意：

```text
请使用 design-critique 技能，对当前项目的第 1 轮成果做独立只读评审。
你只能读取：PRODUCT.md、DESIGN.md、CONTRACT.md、build/、verify/round-01/、tools 的输出。
不要读取 WORKLOG.md，也不要参考任何生成者的解释或历史分数。
先确认你能看到哪些证据；然后按 rubric 打分、列出 P0–P3 问题，并把报告写到 critiques/round-01.md。
```

如果当前宿主没有子会话/隔离上下文：**不要假装独立评审**。把评审清单交给用户，请用户开一个新会话（或换一个没有制作上下文的会话）再评。

### 评审之后

- 生成者读 `critiques/round-XX.md`，先复核问题是否成立，再修 P0/P1。
- 每轮把变更与证据追加到 `WORKLOG.md`。
- 默认最多 3 轮；如果第 2 轮后核心方向仍不成立，回到方向阶段 pivot，而不是在小问题上打补丁。
- 结束时用 `portfolio-case-study` 把过程整理成 `CASE_STUDY.md`，用 `HANDOFF.md` 留给下一个会话。

## DSH 工具与文件的关系

- `read_image` 看截图：评审者要用它检查视觉；只看代码不构成视觉验证。
- `bash` 运行 `node 03-工具/*.mjs` 和本地 dev server / Chrome 截图。
- `subagent` 造隔离的评审上下文；这是本 harness 在 DSH 里最重要的映射。
- `read`/`write`/`edit` 维护 `PRODUCT.md`、`DESIGN.md`、`CONTRACT.md`、`WORKLOG.md` 和 `critiques/`。

本仓库没有使用或修改 DSH 的 profile；`.dsh/skills` 是项目级自动发现。

## 接到已有的代码仓库

有两种做法：

1. **整个 harness 作为新项目的模板**：复制本目录，再在 `build/` 或项目根实现。
2. **把 harness 装进已有仓库**：复制 `.dsh/skills/`、`03-工具/`、`02-文档模板/` 和 `AGENTS.md` 到目标仓库根；技能会按目标仓库的 `PRODUCT.md` 等项目文件工作。注意不要用本仓库的 `AGENTS.md` 覆盖目标仓库已有的 agent 指令，合并规则即可。

如果项目文件已经在别的仓库，让 DSH 会话的工作目录指向那个仓库；本仓库的 harness 技能可以复制过去，工具路径仍按项目根解析。

## 在其他 Agent 中使用

技能采用通用的 `SKILL.md` 结构，可作为普通 Agent Skills 使用：

- Claude Code：可放到项目 `.claude/skills/` 或用户 `~/.claude/skills/`（以该工具当前文档为准）。
- 其他兼容 Agent Skills 的工具：放到其项目级或用户级 skills 目录，或共享的 `.agents/skills/`（DSH 也会扫描）。
- 关键依赖只有 `PRODUCT.md`/`DESIGN.md`/`CONTRACT.md` 等文件约定和 `03-工具/` 下的脚本；如果目标环境没有 `03-工具/`，跳过确定性检查并标记未验证，或把 `03-工具/` 一并复制。

不同宿主的子会话实现不一样；如果没有隔离上下文，按上面的降级方式处理。

## 可选的「更强引擎」

以下工具不是本仓库的依赖，也不会被自动安装。它们会改动你的项目或工具配置，装之前请自己确认：

- **Impeccable**：在项目根运行 `npx impeccable install`，按提示安装 skill 和 hook；随后 `/impeccable critique`、`/impeccable audit`、`npx impeccable detect` 可用。README 列出支持 DeepSeek Harness。
- **Oil UI**：`npx skills add oil-oil/oil-ui --skill oil-ui`；或使用 DSH 原生插件 [dsh-oil-ui](https://github.com/oil-oil/dsh-oil-ui)（按该仓库说明安装）。开源版可用；Pro 为付费。
- **Figma MCP Server**：按 [Figma 官方文档](https://developers.figma.com/01-使用指南/figma-mcp-server/)配置 MCP。写入非草稿文件需要相应权限/座位；先确认团队环境是否允许。

推荐的叠加方式：

- 用 Impeccable 的 detector / critique 作为 `visual-verify` / `design-critique` 的**额外证据来源**；不要让它们的分数替代 `CONTRACT.md` 和人工判断。
- 用 Oil UI 做同屏方向对比和真实浏览器截图；仍然把选择权交回给用户。
- 用 Figma MCP 读取已有设计系统时，先把结果落成 `DESIGN.md` / tokens，再让实现和评审读取同一份真相。

## 常见问题

**技能没有出现在目录里？**

- 确认会话工作目录在本仓库根，或最近的 `.git` 祖先就是本仓库。
- 确认目录是 `.dsh/skills/<name>/SKILL.md`（一层，不能嵌套）。
- 确认 frontmatter 的 `name` 与目录同名，`description` 不为空。
- 新技能通常会被文件夹监视器发现；必要时新开一个会话。
- 环境本身是否就绪可以先用 `node 03-工具/05-环境自检.mjs` 自检（Node 版本、技能 frontmatter、模板、工具、Chrome）。

**Agent 不按流程走？**

- 直接点名技能：`先用 studio-harness，再按 design-brief 开始`。
- 检查 `AGENTS.md` 是否被加载（它应在第一条系统提醒里出现）。
- 如果只是小任务，它跳过完整流程是正确行为；看 L0/L1/L2 判断是不是你想要的级别。

**能不能让 AI 自己选方向、自己评审、直接交付？**

- 可以，但这等于拆掉了 harness 最有价值的两个约束。更建议：让 AI 给推荐和理由，你来做方向选择；评审仍用独立上下文；交付前你自己看截图和未解决问题。
