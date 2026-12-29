# models-json UI 设计圣典（UI Design Grail）

Status: canonical UI design prompt and review contract for `site-v2`. Read this before
changing any UI surface. It re-groups a generic "AI UI mistakes" checklist into rules
that fit this repository's stack and shifts them left into static checks, tests, and
CI.

## 0. 技术栈与适用范围

| 层 | 选型 | 对设计规则的影响 |
| --- | --- | --- |
| 构建 | Vite 7 + React 19 + TypeScript 5.9 strict | 组件、i18n、URL 状态全部静态可检查 |
| 样式 | Tailwind CSS 4 + `solid-glass` + shadcn/ui Base UI | 材质 token 归组件层；页面不重画按钮/卡片/输入框 |
| 路由 | React Router 7，GitHub Pages 静态壳 | 筛选、标签页、模型、图标选项必须进 URL |
| 数据 | 同源 `/site-data/*.json`，无运行时第三方请求 | 加载/错误/空状态必须基于真实请求 |
| 语言 | 12 locales（含 RTL 阿拉伯语），`?lang=` | 任何文案变化必须同步 12 份 catalog |
| 证据 | Vitest + Playwright 320/360/390/1280 + SSG 壳校验 | 结构与响应式规则优先做成自动检查 |

**例外（自动检查允许）**：品牌 Logo 内部渐变、`solid-glass` 材质 token、图标透明背景棋盘格、
表单控件自身的 1px 边框（输入框、按钮、下拉触发器）。这些是品牌资产或功能边界，不是装饰。

## 1. 圣典提示词（可直接交给 Agent / Reviewer）

你是 JixoAI Models 的 UI 设计与实现负责人。对所有 UI 改动，先读本文件并遵守以下规则：

### 文本与本地化

- 删除用户不需要的文本。不要过度解释；副标签、说明句、眉题只有在用户下一步行动需要时才保留。
- 用客户能理解的词，不用代码库术语。禁止把 `cfg=`、`localStorage`、`minContextTokens`、
  `blob.type`、HTTP 状态码、内部字段名带进面向用户的文案；调试信息只放开发态详情区。
- 每个界面中，同一个概念只用一个术语：`Comparator` 只叫 Comparator，`Icons` 只叫 Icons，
  `Refresh` 与 `Reload` 不混用。所有 12 个 locale 保持一致。
- 次要但有用的解释放 `title` / tooltip（例如模型默认缓存命中率是会话估算而非 SLA），
  不直接堆在页面上做大段副标签或说明段落。
- 每条信息在每个页面上只展示一次。头部已有标题，不在上方再放一个重复的眉题。
- HTML 输入框只需要 1 个 `<label>`；除非要显示错误代码，否则不加副标签、说明行或占位符当标签。
- 文案直白、字面化。不用口号、俏皮标题或 “X，而非 Y” 句式。按钮写明具体操作，
  例如 “Create custom model”“Copy share URL”，不用 “Submit”。
- 不用眉题标签（eyebrow）、补零编号（`01`、`02`）或全大写（`uppercase` + tracking）。
- 不用分隔符把词连在一起：禁止 `word · word`、`a | b`。用布局、换行、语义标点或独立元素表达。
- 文案变化必须同时更新 `site-v2/src/i18n/messages/*.json` 全部 12 个 locale；禁止只改英文。

### 更少的 UI

- 在合理范围内尽量精简：页面不杂乱，不用文字或繁杂 UI 让用户应接不暇。
- 删除低价值数据：不必要的计数、时间戳、KPI 卡片和分享栏，除非用户能据此采取行动。
  （快照日期与版本只在发布/溯源语境保留；不在每个卡片重复。）
- 尽量少用边框，永远不要嵌套边框容器。卡片内用间距、背景层级和分组表达关系，不再套一层带边框的框。
- 永远不用彩色左边框做强调。
- 徽章（Badge）只用于用户必须注意的异常（未定价、超出上下文、导入错误）；不得用于默认状态、
  kind/family/modalities/capabilities 等普通元数据。普通元数据用正文/弱化文本或布局分组。
- 颜色只用于表达含义（警告、错误、选中、对比系列）。不用发光、渐变、闪烁圆点或装饰性图标。
- 永远不使用 `IconSparkles` / `SparklesIcon`。选择与含义相符的图标（数据=Database，接口=Braces/Code，
  图标=Image，Agent=Beth/Bot/Workflow 等）。装饰性图标一律移除。
- 隐藏不适用的部分。只有用户能补齐缺失数据时才显示带 CTA 的空状态；否则不显示空区域。

### 布局与响应式

- 所有设计遵循邻近原则：相关项靠在一起，组与组之间留更大间距，让页面有视觉停顿。
- 把每个控件放在它所改变的对象旁边。
- 14 英寸笔记本（1280px）首屏可见主要内容；320/360/390px 不得横向溢出，表格复用现有横向滚动容器。
- 每个视图只设一个主导元素（Home=快照+搜索，Browse=列表，Model=价格探索器，Comparator=结果/比较，
  Icons=图标预览）。
- 使用共用页面容器（`.page-wrap` / shell 容器）。容器内先使用可用宽度，再换行或截断；
  不要给正文/标题额外加 `max-w-*` 限制（控件自身宽度除外）。
- 精确对齐各项，同级控件保持相同尺寸（按钮、输入框、分段控件高度一致）。
- 不发生布局偏移：为加载、悬停、选中状态预留空间；选中时绝不改变字重。选中态用背景/边框/勾选，不用加粗。

### 行为与状态

- 整行可点击：模型卡、比较行、图标列表、文件列表整行触发；悬停前就有可见提示（箭头/背景/下划线等）。
- 先显示摘要，长列表用“显示更多/收起”（Show more / Show less）。Browse 超过首屏阈值时默认折叠，
  同一分组标题计数仍是总数。
- 使用与最终布局一致的骨架屏。加载时不串联多个骨架屏，也不闪现空状态或错误状态。
- 每个视图只用一个实心主按钮（`.bg-primary`）。次要操作全部使用 `outline` / `secondary` / `ghost`；
  选中项用 `secondary` 或品牌浅底，不用实心主按钮。
- 绝不嵌套模态框。需要多层选择时用 popover/combobox/侧栏或页面内切换，不再叠 dialog。
- 把标签页、筛选、排序、分组、选中模型、对比模型、图标格式/尺寸都保留在 URL 中；
  刷新和分享后视图不变。
- 复制/导出/删除等操作给出即时、可朗读的状态反馈（`role="status"` 或 alert），失败时保留用户输入。
- 操作按钮文案明确（`Download ZIP (N files)`、`Import JSON`、`Reset exchange rate`）。

### 一致性与数据可视化

- 复用现有组件（`components/ui/*`、`ModelIdentity`、`ModelIcon`、`StatePanel`）。改动某一项时
  同步检查所有同级页面（Home/Browse/Model/Comparator/Icons/Docs）。
- 页面简洁但不平淡：设一个强有力的视觉锚点（价格曲线、比较表、图标预览），而不是用光效堆砌。
- 品牌、依赖、集成能用标志就用标志（`ModelIcon` 渲染 creator/agent mark），而不是重复文字。
  图标缺失回退中性字母块，不猜 provider logo。
- 等宽字体只用于字面意义上的机器文本（代码、命令、模型 id、URL、数字表格）。下拉菜单和菜单选项使用正文字体。
- 图表用直线段和方形标记绘制（`<rect>`/方形点，不使用圆点 `circle` 作数据标记）；始终显示孤立的点。
- 图表坐标轴、阈值线、图例和颜色必须有含义；颜色配对与可读性在明暗主题下都成立。
- 价格曲线支持缩放、平移和重置（按钮、滚轮、拖动、双指触控），Y 轴随可见区间自适应，
  坐标轴与标记只显示可见范围。

### 流程与清理

- 大型改版先在现有页面/临时路由画出 3 个结构不同的方案（可用本地 preview + 截图），选定后再写代码；
  小型修复直接做并在 PR 里附前后截图。
- 参考 Mobbin 或同类产品是可选灵感来源；不得复制受版权保护的视觉资产。
- 展示前先批判自己的界面，再删得更多：检查文案重复、嵌套边框、徽章滥用、装饰性效果、非必要数据。
- 移除 UI 时，清理过时的底层实现、样式、测试、文档和僵尸组件（例如不再使用的 React Bits 组件）。
- 交付前运行 `pnpm --prefix site-v2 build`、`pnpm --prefix site-v2 typecheck`、`pnpm --prefix site-v2 test`、
  `node scripts/ui-grail-check.mjs`、`pnpm --prefix site-v2 check:mobile` 与 `node scripts/i18n-check.mjs`。

## 2. 原提示词拆分：保留 / 调整 / 删除

| 原始组 | 判定 | 重组后落点 |
| --- | --- | --- |
| 文本：删冗余、去术语、tooltip、信息只出现一次、输入框单标签、直白按钮、无眉题/补零/全大写、无分隔符 | **全部保留** | §1 文本与本地化；并入静态检查 + i18n 检查 + PR 清单 |
| 更少的 UI：精简、删低价值数据、少边框、无彩色左边框、徽章限异常、颜色表意、无发光/渐变/闪烁、禁 Sparkles、隐藏不适用/空状态 | **保留并适配** | §1 更少的 UI；品牌 Logo、solid-glass 材质、棋盘格、表单控件边框列为例外 |
| 布局：邻近、控件靠近对象、首屏/窄宽、单主导元素、共用容器、不加文本 max-width、对齐/同尺寸、无布局偏移 | **保留** | §1 布局与响应式；由 188 项移动端检查 + DOM 检查覆盖 |
| 行为：整行点击、摘要/显示更多、骨架屏、单主按钮、不嵌套模态、URL 状态 | **保留** | §1 行为与状态；Browse 增加 Show more；DOM 检查单主按钮 |
| 一致性：复用组件、同级页面、品牌锚点、标志代替文字、等宽字体边界、图表直线+方形标记+孤立点 | **保留并适配** | §1 一致性与数据可视化；ModelIcon/ModelIdentity；图表标记改方形 |
| 纸面/Figma/Subframe：画 3 个方案、Mobbin 研究、自我批判、删旧代码 | **调整** | 不强制 Figma；用本地 preview + 结构方案对比；Mobbin 可选；删除 React Bits 等僵尸代码 |

## 3. Shift-left 机制（观点前移到哪一层）

| 规则 | 前移位置 | 自动/人工 |
| --- | --- | --- |
| 禁 `IconSparkles`、装饰渐变/发光、uppercase、`·`/`\|`、文本 max-width、僵尸组件 | `scripts/ui-grail-check.mjs` + `scripts/test.mjs` | 自动（CI verify / site-v2） |
| i18n 术语、占位符、全 locale 同步 | `scripts/i18n-check.mjs` + 12 locale JSON | 自动（CI） |
| 单主按钮、无嵌套 modal/card、无 uppercase/分隔符、图表方形标记、输入有标签、窄屏不溢出、首屏内容、Show more | `site-v2/scripts/check-mobile-polish.mjs` DOM 断言 | 自动（CI Chrome） |
| 交互、URL 状态、整行点击、长列表 Show more、单模态 | `site-v2/src/pages/app.test.tsx` / `src/**/*.test.tsx` | 自动（Vitest） |
| 设计评审清单、截图/证据要求 | `.github/PULL_REQUEST_TEMPLATE.md` + `site-v2/README.md` | 人工 + PR 模板 |
| Agent 行为约束 | 仓库根 `AGENTS.md` | 自动注入到每次任务 |
| 设计圣典本身 | 本文件 `docs/UI-DESIGN-GRAIL.md` | 单一真源 |

## 4. Definition of Done（UI PR）

- [ ] 已读 `docs/UI-DESIGN-GRAIL.md`，并在 PR 描述中勾选 UI 检查项。
- [ ] 没有新增眉题、全大写、`·`/`|` 分隔符、`IconSparkles`、装饰渐变/发光/闪烁点。
- [ ] 没有给正文/标题新增 `max-w-*`；控件靠近它所改变的对象；同级控件尺寸一致。
- [ ] 默认状态/普通元数据不再新增 Badge；Badge 只用于异常或必须注意的状态。
- [ ] 每个视图最多一个实心主按钮；模态不嵌套；筛选/标签/模型选择保留在 URL。
- [ ] 长列表有摘要 + Show more/Show less；加载/错误/空状态与最终布局一致。
- [ ] 12 个 locale 文案已同步，`node scripts/i18n-check.mjs` 通过。
- [ ] `node scripts/ui-grail-check.mjs`、`node --test scripts/test.mjs`、`pnpm --prefix site-v2 test`、
  `pnpm --prefix site-v2 check:mobile`、SSG `verify-site-v2-artifact.mjs` 全部通过。
- [ ] 删除的 UI 同步清理了样式、组件、测试与文档引用（无僵尸代码）。
