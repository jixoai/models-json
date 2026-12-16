# models-json site v2 — Keel-Vision taste review (#435)

评审人：Keel-Vision（本会话本人，非子代理） · 2026-12-17
对象：`jixoai/models-json` @ `47b1344`（site-v2 scaffold 已合入 main；`docs/SITE-V2.md`）
预览：`http://127.0.0.1:13681 (packaged `pnpm --prefix site-v2 preview`)` · 浏览器：Chrome headless · 1280×900 / 390×844 · light/dark · 4 routes + search overlay + empty/loading/error。
基线：`pnpm --prefix site-v2 typecheck` ✓、`test` 39/39 ✓、`build` ✓。完整报告：[`report.html`](report.html)，原始数据：[`review.json`](review.json)。

## 结论

方向正确但仍未到上线级：信息架构、路由、数据状态与桌面版基础层级已经立住；上线前必须先修 2 个 P0（模型卡裁切、移动端 Hero 搜索空壳）和 5 个 P1（搜索弹层、空查询误跳转、移动端详情头、移动端导航/触控、solid-glass 表面 token 被覆盖）。

| 优先级 | 数量 | 核心问题 |
|---|---:|---|
| P0 | 2 | ModelCard 头部溢出裁切；390 Hero 搜索按钮变空白框 |
| P1 | 5 | 搜索弹层 0 padding/无关闭/非全屏；空 query + Enter 误跳转；移动端详情头被挤压；移动端隐藏导航且 32×32 触控区；surface token 被 bg-card/xx 覆盖 |
| P2 | 5 | Geist 字体未加载；首页摘要区重复；卡片 tier/footer 文案；计算器移动端结果在首屏外；loading/error 造型与文案 |

## 标注截图

- **P0-1 ModelCard 头部溢出，长 model id 把标题/LLM 徽章挤出卡片并被裁切** — [annotated-02-model-card-clipping.png](screenshots/annotated-02-model-card-clipping.png) · [browse-light-1280.png](screenshots/browse-light-1280.png) · [browse-dark-1280.png](screenshots/browse-dark-1280.png) · [browse-light-390.png](screenshots/browse-light-390.png)
- **P0-2 390 宽 Hero 搜索触发按钮只剩空白玻璃框，看起来像坏掉的输入框** — [annotated-01-mobile-hero-search.png](screenshots/annotated-01-mobile-hero-search.png) · [home-light-390.png](screenshots/home-light-390.png) · [home-dark-390.png](screenshots/home-dark-390.png)
- **P1-1 SearchModel 弹层 0px 内边距、无可见关闭按钮；390 宽不是设计稿要求的全屏 sheet** — [annotated-03-search-dialog.png](screenshots/annotated-03-search-dialog.png) · [annotated-04-search-mobile.png](screenshots/annotated-04-search-mobile.png) · [search-light-1280.png](screenshots/search-light-1280.png) · [search-light-390.png](screenshots/search-light-390.png) · [search-dark-390.png](screenshots/search-dark-390.png)
- **P1-2 空 query 打开搜索即返回 50 条并默认高亮首条；Cmd+K 后直接 Enter 会跳到无关模型** — [annotated-09-search-empty-enter.png](screenshots/annotated-09-search-empty-enter.png) · [search-empty-light-1280.png](screenshots/search-empty-light-1280.png) · [search-empty-light-390.png](screenshots/search-empty-light-390.png)
- **P1-3 390 宽详情页头部被操作按钮挤压：H1 断成 3 行，facts 单列把首卡拉到 444px** — [annotated-05-mobile-detail-header.png](screenshots/annotated-05-mobile-detail-header.png) · [detail-light-390.png](screenshots/detail-light-390.png) · [detail-dark-390.png](screenshots/detail-dark-390.png)
- **P1-4 390 宽隐藏全部一级导航且没有替代入口；Header 图标触控区只有 32×32** — [annotated-06-mobile-nav-targets.png](screenshots/annotated-06-mobile-nav-targets.png) · [home-light-390.png](screenshots/home-light-390.png) · [detail-light-390.png](screenshots/detail-light-390.png) · [live-home-light-390.png](reference-v1/live-home-light-390.png)
- **P1-5 固体玻璃表面 token 被手写透明度工具类覆盖，同页卡片厚度不一致、rim 层级被抹平** — [annotated-07-solid-glass-override.png](screenshots/annotated-07-solid-glass-override.png) · [home-light-1280.png](screenshots/home-light-1280.png) · [browse-light-1280.png](screenshots/browse-light-1280.png) · [detail-light-1280.png](screenshots/detail-light-1280.png) · [calculator-dark-1280.png](screenshots/calculator-dark-1280.png)
- **P2-1 字体 token 声明 Geist Variable / Geist Mono Variable，但站点未加载这两个字体，实际全部回退系统字体** — [home-light-1280.png](screenshots/home-light-1280.png) · [detail-light-1280.png](screenshots/detail-light-1280.png)
- **P2-2 首页右栏摘要区语义重复、3 张卡才容纳一组数字 + 两条 meta** — [annotated-08-home-hierarchy.png](screenshots/annotated-08-home-hierarchy.png) · [home-light-1280.png](screenshots/home-light-1280.png) · [home-dark-1280.png](screenshots/home-dark-1280.png)
- **P2-3 ModelCard 价格层级文案 “1” 无单位，footer 又重复 “Baseline prices”** — [browse-light-1280.png](screenshots/browse-light-1280.png) · [home-light-1280.png](screenshots/home-light-1280.png)
- **P2-4 计算器移动端结果在首屏下方 342px 之外（y=1186），调参后必须滚三屏才看到结果** — [calculator-light-390.png](screenshots/calculator-light-390.png) · [calculator-dark-390.png](screenshots/calculator-dark-390.png)
- **P2-5 Loading / Error 态造型与浏览页不匹配，错误文案泄露内部请求路径** — [browse-loading-light-1280.png](screenshots/browse-loading-light-1280.png) · [browse-error-light-1280.png](screenshots/browse-error-light-1280.png) · [browse-empty-light-1280.png](screenshots/browse-empty-light-1280.png)

## 全量证据

- 16 张路由矩阵：`screenshots/{home,browse,detail,calculator}-{light,dark}-{1280,390}.png`
- 搜索 overlay：`screenshots/search-{light,dark}-{1280,390}.png`、`search-empty-light-{1280,390}.png`
- 状态：`screenshots/browse-{empty,loading,error}-light-1280.png`
- v1 生产站对照：`reference-v1/live-home-{light,dark}-{1280,390}.png`
- 标注图：`screenshots/annotated-*.png`
- HTML 报告：`report.html`（建议用浏览器打开或发布为 Pages artifact）
