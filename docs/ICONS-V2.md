# models-json site v2: 图标来源、静态矩阵与响应式加载设计
Status: research and design proposal (2026-12-17); the brand-icon slice was
implemented in `site-v2/` on 2026-12-18 (see "Implementation status" below).
No catalog data or schema is changed.

- Owner issue: [jixoai/keel#428](https://github.com/jixoai/keel/issues/428)
  (the task text said `models-json#428`; the real issue is in `jixoai/keel`)
- Prior design: [`docs/SITE-V2.md`](SITE-V2.md), [PR #3](https://github.com/jixoai/models-json/pull/3)
- Worktree: `/Users/admin/Development/GitHub/jixoai/fde2e/.worktrees/models-json-icons-research`
- Branch: `docs/icons-v2-research`, based on `origin/main` at `85bddce`
- Research date: 2026-12-17. Scope: sources/licensing, static matrix and manifest,
  GitHub Pages delivery, prerendered responsive loading, icon service/ZIP/canvas,
  vendor/iconName orthogonality, budgets, P0/P1/P2.

Evidence labels: **[已验证]** official docs/package metadata read on 2026-12-17;
**[实测]** reproduced in this worktree; **[建议]** design recommendation;
**[UNVERIFIED]** must be checked in implementation.

## Implementation status (2026-12-18)

- Owner decision (issue #6): this is a fully MIT, public-good service; brand
  marks ship directly (nominative use + NOTICE/LICENSE + takedown on complaint).
  AVIF is optional/experimental. Implemented in `site-v2/`, not `site/`.
- Sources: 16 creator marks matching `dist/creators/catalog.json` iconNames,
  vendored under `site-v2/icons/src/` from
  `@lobehub/icons-static-svg@1.107.0` (MIT); registry at
  `site-v2/icons/registry.json`; `site-v2/icons/{LICENSE-lobe-icons,NOTICE}`.
  Generation-specific marks (kimi/qwen/doubao/etc.) are deferred until the
  catalog data references them; the multi-source Simple Icons/Gilbarbara
  fallback is not needed for these 16 marks.
- Build: `scripts/build-icons.mjs` normalizes the SVGs and renders
  `32,48,64,96,128,192,256,512` px in PNG, WebP lossless, AVIF lossless and
  AVIF q60 from the vector; outputs `site-v2/public/icons/<icon>/<hash8>/…`,
  stable aliases, `/icons/manifest.json` and `/icons/<icon>/manifest.json`.
  `scripts/build-icons.mjs --check` verifies hashes, magic bytes, pixel sizes
  and alpha (when sharp is present), manifests, orphan files and the generated
  compact TS module; CI runs it after the frozen install. Measured output:
  16 icons, 1,075 files, 2.03 MB of variant bytes (single path).
- UI: `ModelIcon` renders color marks with `<picture>` (SVG → WebP srcset →
  PNG), mono marks (`openai`, `xai`) with a CSS mask, and a neutral monogram
  fallback when missing; used on model cards and the model detail header.
  `/icons/` implements search/filter, preview, row/column/cell/range selection,
  presets, URL state, single download/copy, two CI-built static packs at
  `/icons/packs/` (transparent SVG vector pack or 512 px WebP pack, each with
  manifest + LICENSE + NOTICE), lazy `client-zip` ZIPs for custom selections
  with selection manifest + LICENSE + NOTICE, and a canvas custom-size
  re-render that checks `blob.type`. No upload or third-party origin.
- Deferred: generation marks, usage audit/old hash cleanup, optional fixed
  bundles/CDN long-cache; GitHub Pages MIME for webp/avif is checked after
  deploy (see PR evidence).
## 0. 结论先行
| 领域 | 决策 |
| --- | --- |
| 主来源 | `@lobehub/icons-static-svg@1.107.0` (MIT) 的 symbol marks；不用 `-text` 字标 |
| 辅来源 | Simple Icons 16.41.0 (CC0，逐图标 license) 与 Gilbarbara `logos` (CC0) 仅补缺；Lucide (ISC) 仅通用 UI |
| 不用 | Iconify 运行时 CDN、Lucide 品牌近似图、截图描摹、无书面许可的自绘 mark、zcode 资产 |
| 许可 | registry 逐图标记录 SPDX/版权/源/商标；站点与 ZIP 附 `LICENSE-lobe-icons` + `NOTICE`；提名性使用，不称背书 |
| 矩阵 | 32/48/64/96/128/192/256/512 × SVG/PNG/WebP lossless/AVIF lossless/AVIF q60；全部构建期预生成入库 |
| 加载 | 预渲染 `<picture>`：SVG → WebP `srcset`+`sizes` → PNG；固定 width/height；首屏外 lazy；仅 LCP 图标 preload |
| 构建 | 归一化 SVG → sharp 从矢量直接渲染每个尺寸 → 内容哈希 + 不可变路径/稳定别名 → `--check` |
| 服务 | `/icons/` 搜索/过滤、行列/单元格选择、单图下载、复制 SVG/PNG、静态全部图标透明包（SVG 或 512 WebP + 许可 + manifest）、懒加载 `client-zip` 自定义选择打包 |
| 正交 | `vendor` 与 `iconName` 解耦；manifest 不拥有 vendor；缺图回退字母块，不按 provider 猜图 |
| 预算 | 40–64 个 iconName；64 个全套约 5.85 MB（双路径约 11.7 MB）；首页图标 ≤30 KB gzip、≤16 请求 |

三个需要 Owner 定的点见 §8.5；其余为有明确取舍的建议。
## 1. 前提与既有决策
本文件深化 [`docs/SITE-V2.md`](SITE-V2.md) §5–§6，不重新讨论栈、路由、i18n 或
SearchModel。前提：GitHub Pages 纯静态、无服务端/CDN/按请求协商/自定义响应头；
`vendor`/`iconName` 只在 site-data overlay，不进入 catalog schema v1；`site-v2/`
scaffold 由另一 lane 写，本文件只给接口契约，不碰 `site-v2/`、线上 `site/`、
`models.json`/CSV/构建脚本。图标只用于识别，不作背书，不做与官方 guidelines
冲突的改色/变形/加字。

两处对 SITE-V2 的勘误（**[实测]**）：`@lobehub/icons-static-svg@1.107.0` npm
unpacked 为 **2,535,184 bytes / 1,003 条目 / 1,001 SVG**（SITE-V2 的 4.8 MB 不是
当前 tarball 值）；按 `-color/-text/-brand/-text-cn` 归并的基名是 **362 个**
（256 color、357 text、18 brand、10 text-cn），不是 390。
## 2. 图标来源与许可（问题 1）
### 2.1 对比
| 来源 | 许可 | AI 厂商覆盖 | 格式/尺寸 | 品牌色/单色 | 结论 |
| --- | --- | --- | --- | --- | --- |
| LobeHub Icons | MIT，© 2023 LobeHub [S05] | 强：1,001 SVG、362 基名；22/22 主流厂商有 mark [S03][S04][S44] | 静态 SVG，另有 PNG/WebP；color/text/brand 变体 | 彩色、currentColor 单色、字标 | **主来源**；只取 symbol |
| Simple Icons | 仓库 CC0-1.0，但**逐图标 license 可不同** [S06][S08] | 中：约 3,400+；有 Anthropic/Claude/Gemini/DeepSeek/Meta/Kimi/MiniMax/HuggingFace/NVIDIA；缺 OpenAI、xAI/Grok、Qwen、Mistral 裸名、Moonshot、Zhipu、Tencent [S07][S44] | SVG/npm/CDN；单色 + `hex` | 单色；品牌色需另取 | **辅来源**，逐图标查 license |
| Gilbarbara `logos` / Iconify `logos` | CC0 [S16] | 2,093 个；有 OpenAI/Anthropic/Grok/Qwen/Moonshot AI/MiniMax；缺 Zhipu/Tencent | SVG，可构建期导入 | 彩色/单色 | **辅来源**，不跑 Iconify 运行时 |
| Lucide | ISC [S11] | 无品牌图标；官方明确不接受 [S10] | SVG，24px 网格 | 单色/描边 | 仅 fallback/UI |
| Tabler | MIT [S12] | 6,991 个 UI；官方页未列品牌 | SVG/PNG/PDF/EPS | 单色 | 备选 UI |
| Heroicons | MIT [S13] | 316 个 UI；无品牌 | SVG，24/20/16 | 单色 | 备选 UI |
| Iconify | 站点 Apache-2.0；**每集 license 不同** [S14][S15] | 300k+/200+ 集 | API/CDN/自托管/构建期 | 取决于集 | 只做发现/导入，不做运行时 |
### 2.2 覆盖与推荐组合
22 个主流 provider 都能落到 LobeHub vendor mark：`alibaba*`→qwen/alibaba；
`anthropic`→anthropic/claude；`deepseek`→deepseek；`google*`→google/gemini；
`meta`→meta；`mistral`→mistral；`moonshotai*`→moonshot/kimi；`openai`→openai；
`perplexity`→perplexity；`stepfun*`→stepfun；`tencent-tokenhub`→tencent/hunyuan；
`volcengine`/`byteplus`→bytedance/doubao；`xai`→xai/grok；`zhipuai`→zhipu；
`minimax*`→minimax；`cohere`→cohere。

已知缺口，不要凭空补：LobeHub 无 `llama`、`seed`、`codestral`、裸 `glm` 专用
mark，用 `meta`、`doubao`/`bytedance`、`mistral`、`zhipu` 代际 mark，或拿到书面
许可后新增。Simple Icons 无 OpenAI/xAI/Grok/Qwen/Mistral 裸名/Moonshot/Zhipu/
Tencent；其 `minimax` 是 custom license，不能按 CC0 处理。Iconify `logos` 可补
OpenAI 等，但同样缺 Zhipu/Tencent。

**推荐**：P0 只启用 22 个 vendor 默认 + 约 10 个代际 mark（约 32 个 iconName），
全部来自 LobeHub；P1 扩到 64，只有 LobeHub 缺失且许可清楚时才用 Simple Icons/
Gilbarbara；**永远不用** Iconify 运行时 URL、Lucide 品牌近似图、截图描摹、无书面
许可的设计稿、zcode 专有资产。
### 2.3 Attribution 与商标
MIT 要求在所有副本/实质部分保留版权与许可声明。因此：站点 `/icons/` 或 footer
写明 “Brand icons from LobeHub Icons (MIT) and other credited sources; all marks
are trademarks of their owners, used nominatively to identify models/vendors; no
endorsement is claimed.”；发布 `site/icons/LICENSE-lobe-icons`（MIT 全文，© 2023
LobeHub）与 `NOTICE`（逐来源/逐图标 license + 商标注记）；ZIP 内附两者和
manifest。自定义 mark 必须有 `license/source/trademark/owner` 字段；没有许可就
回退字母块。收到品牌方要求时替换文件 + 更新 registry，不改组件。`-text` 字标
默认不进 UI：含文字、无法本地化、RTL/窄布局会拉伸；若保留必须标
`kind:"wordmark"` 且不用于模型列表。
## 3. 构建管线（问题 3）
### 3.1 输入与布局
```text
site/data/icon-registry.json      # 手写源：iconName -> 源文件/license/vendorIds/ink
site/data/vendors.json            # vendor -> defaultIconName / 允许的 iconNames
site/icons/src/<iconName>.svg     # 固定版本 vendored 的归一化源（入库）
site/icons/{LICENSE-lobe-icons,NOTICE}
site/public/icons/manifest.json   # 轻量索引，不展开 variants
site/public/icons/<iconName>/manifest.json
site/public/icons/<iconName>/<hash8>/{vector.svg,32.png...512.avif,32-q60.avif...}
site/public/icons/<iconName>/{vector.svg,32.webp,...}   # 稳定别名
scripts/{build-icons.mjs,check-icons.mjs}
```
构建期不访问 npm/Iconify/网络；源已 vendored，`site/package-lock.json` 固定
`sharp/svgo/oxipng`。registry 每项至少含 `iconName`、`vendorId`、`vendorIds[]`、
`kind`（brand/mono/generic）、`sourceFile`、`sourcePackage`、`sourceVersion`、
`license`、`copyright`、`trademark`、`guidelines?`。只放 symbol mark，不放字标。
### 3.2 归一化
| 规则 | 做法 |
| --- | --- |
| viewBox | 保留；无 viewBox 拒绝入库 |
| 尺寸 | `removeDimensions`，去掉 `width/height="1em"` 和 `style` |
| 颜色 | 彩色保留品牌色；单色根节点 `fill="currentColor"`，去掉子节点硬编码 fill（`none`/`url(#...)` 除外） |
| 元数据 | 去 title/desc/注释/metadata/sodipodi/inkscape；无障碍文本由 `img alt` 提供 |
| 安全 | 拒绝 script、foreignObject、事件属性、外部 `image href`、`javascript:` |
| 几何 | 不改路径；`cleanupIds` 保留被 `url(#...)` 引用的 id；不强制改 viewBox |
| 方框 | 栅格 `fit:"contain"` 放入正方形透明画布，保留安全边距，不裁切/拉伸 |

SVGO 用 `preset-default`，关闭会破坏品牌色的 `convertColors`，启用
`removeDimensions`；插件与版本写入 manifest 的 `normalizer` 字段。
### 3.3 渲染矩阵与实测体积
尺寸 `32,48,64,96,128,192,256,512`。格式：SVG（一次生成）、PNG
(`compressionLevel:9,adaptiveFiltering:true`，可选 `oxipng -o max --strip safe`)、
WebP lossless (`effort:6`)、AVIF lossless (`effort:6,chromaSubsampling:'4:4:4'`)、
AVIF q60（`quality:60,effort:6`）。必须从矢量直接渲染目标尺寸：
`sharp(svg,{density:2400}).resize(size,size,{fit:'contain'})`，不要从 512 降采样。
透明背景，禁止白底。

**[实测]** 20 个代表 mark（OpenAI/Anthropic/Claude/Gemini/DeepSeek/Qwen/Kimi/
Zhipu/MiniMax/Meta/Mistral/Grok/Hunyuan/Doubao/xAI/NVIDIA/HuggingFace/Perplexity/
Cohere/StepFun），sharp 0.35.6 / libvips 8.18.8 / librsvg 2.63.4，8 尺寸：

| 每图标 8 尺寸合计 | PNG | WebP lossless | AVIF lossless | AVIF q60 | SVG |
| --- | ---: | ---: | ---: | ---: | ---: |
| 平均 bytes | 29,654 | 16,689 | 29,142 | 14,523 | 1,307 raw / 685 gzip |
| 32 px | 679 | 410 | 1,185 | 738 | 同一 vector |
| 128 px | 2,599 | 1,592 | 2,949 | 1,526 | 同一 vector |
| 512 px | 12,634 | 6,486 | 10,028 | 4,510 | 同一 vector |

结论：平坦图标上 **WebP lossless 是栅格显示的最小通用格式**；AVIF lossless 比
WebP 大约 75%，q60 比 WebP lossless 小约 13% 但有损，只适合下载/弱网预览。SVG
平均 1.3 KB raw/0.69 KB gzip；32 px 时 WebP 更小，但 SVG 在 64 px 以上通常更小
且一份覆盖所有 DPR，SVG 优先合理。个别复杂 SVG 可达 101 KB，registry 记
`sourceBytes`；建议 >8 KB 的 mark 走 `preferRaster`，显示 128/256 WebP。
### 3.4 命名、缓存与 manifest
双路径：`/icons/<icon>/<hash8>/32.webp`（不可变，组件用）与
`/icons/<icon>/32.webp`（稳定别名，下载/复制用）。`hash8` = 归一化源 SHA-256
前 8 位，manifest 存完整 sha256；源变则路径变，旧 hash 保留最近 2 版（超 90 天
或体积阈值再清理）。组件用不可变路径，稳定别名便于文档/复制；两份字节由构建器
校验一致。64 个 iconName 存储约翻倍到 11–12 MB，仍远低于 1 GB。GitHub Pages
实际是 `Cache-Control: max-age=600`，不能设 immutable **[实测 S45]**；immutable
只能靠内容路径表达，未来加 CDN 可直接对 hash 路径设长缓存。稳定别名不能覆盖成
不同字节而不改 manifest。

索引 `icons/manifest.json`（服务页/检查用；普通页面不加载）：
```json
{"schemaVersion":1,"sourceVersion":"@lobehub/icons-static-svg@1.107.0","generatedAt":"2026-12-17",
 "icons":[{"iconName":"deepseek","displayName":"DeepSeek","vendorId":"deepseek","vendorIds":["deepseek"],
  "kind":"brand","ink":"color","license":"MIT","viewBox":"0 0 24 24","sourceHash":"3f9c2a1b",
  "sourceSha256":"…","formats":["svg","png","webp","avif","avif-q60"],"sizes":[32,48,64,96,128,192,256,512],
  "manifest":"/icons/deepseek/manifest.json"}]}
```
单图标 `icons/deepseek/manifest.json`：
```json
{"schemaVersion":1,"iconName":"deepseek","vendorId":"deepseek","kind":"brand","ink":"color",
 "viewBox":"0 0 24 24","sourceHash":"3f9c2a1b",
 "attribution":{"license":"MIT","copyright":"Copyright (c) 2023 LobeHub","source":"https://github.com/lobehub/lobe-icons",
  "notice":"/icons/LICENSE-lobe-icons","trademark":"DeepSeek is a trademark of its owner; used nominatively."},
 "variants":[
  {"format":"svg","path":"/icons/deepseek/3f9c2a1b/vector.svg","stablePath":"/icons/deepseek/vector.svg","bytes":2164,"sha256":"…"},
  {"format":"webp","size":32,"path":"/icons/deepseek/3f9c2a1b/32.webp","stablePath":"/icons/deepseek/32.webp","bytes":410,"sha256":"…"}]}
```
拆分理由 **[实测/建议]**：64 iconName × 33 variant 的单文件约 250 KB raw/40–50 KB
gzip；索引 + 按需单图标 manifest 把首屏压到约 15–20 KB raw/5–7 KB gzip。普通页面
由 Vite 虚拟模块拿编译期裁剪的 `Record<iconName, IconRecord>`，不请求 manifest。
### 3.5 增量构建与校验
缓存键 = `normalizedSvgSha256 + sharp/libvips/rsvg 版本 + 编码参数 + size + format`；
`--force` 全量，`--only <icon>` 单图标。`build-icons.mjs --check` 不写文件，验证：
iconName 唯一且 vendorIds 可解析；variant 存在、bytes/sha256/magic bytes/尺寸精确、
透明背景；无孤儿文件、无缺失 stable alias、manifest 无死链；每项有 license/
copyright/source/trademark（无许可的自定义 mark 直接失败）；单文件 >40 KB 警告、
>80 KB 失败（512 AVIF 可豁免）；同输入重复构建哈希一致，跨平台不一致则失败并
提示固定 CI 镜像，而不是静默提交。

CI：`npm ci --prefix site` → `build-icons --check` → `build-site-data` →
`site build`。部署不重新编码；只有 registry/源版本变化才显式生成并提交产物。
不要在 Pages Action 里跑全量 sharp：编码时间与 libvips 差异会让部署不可复现。
## 4. SSG/预渲染响应式加载（问题 2）
### 4.1 尺寸算法
组件只接受设计令牌 `16|20|24|32|40|48|64|96|128`，页面代码不允许任意数字。
给定 `size`：`sizes="<size>px"`、`width/height="<size>"`、CSS 固定盒子；候选宽度
从“≥size 的最小矩阵宽度”取到“≥3*size 的最小矩阵宽度”，最多 5 个，去重升序。
例：24→32/48/64/96；48→48/64/96/128/192；64→64/96/128/192；96→96/128/192/
256/512（若认为 512 过跳，可截到 256，最多上采样一个矩阵步长）。`srcset` 用
`w` 描述符，不混用 `x` + `sizes`；固定尺寸的 `sizes` 必须是精确 CSS 宽度，
省略会被当成 `100vw`。栅格-only 时 WebP 是第一 source；有 SVG 时 SVG 第一。
### 4.2 品牌彩色 mark
```html
<picture>
  <source type="image/svg+xml" srcset="/icons/deepseek/3f9c2a1b/vector.svg">
  <source type="image/webp" sizes="24px" srcset="/icons/deepseek/3f9c2a1b/32.webp 32w,
    /icons/deepseek/3f9c2a1b/48.webp 48w, /icons/deepseek/3f9c2a1b/64.webp 64w, /icons/deepseek/3f9c2a1b/96.webp 96w">
  <img src="/icons/deepseek/3f9c2a1b/32.png" sizes="24px" width="24" height="24" alt=""
    decoding="async" loading="lazy" srcset="/icons/deepseek/3f9c2a1b/32.png 32w,
    /icons/deepseek/3f9c2a1b/48.png 48w, /icons/deepseek/3f9c2a1b/64.png 64w, /icons/deepseek/3f9c2a1b/96.png 96w">
</picture>
```
同一行已有可见 vendor/model 名时 `alt=""`；否则用本地化 `alt="{vendor} logo"`，
不把 iconName 当 alt。首屏第一行/唯一 LCP 图标用 `loading="eager"`（或省略），
只给一个 `fetchpriority="high"`；其余不抢优先级。不要给每个图标 preload；只有
图标本身是 LCP 时才 preload，且 URL 必须与 `<picture>` 实际选择一致，避免重复下载。
### 4.3 单色 mark（currentColor）
外部 SVG 经 `<img>` 加载是独立文档，页面 `color` 不会传入，`currentColor` 落到
SVG 自身/UA 默认色；用 CSS mask **[已验证 S25/S23]**：
```html
<span class="model-icon-mask" role="img" aria-label="DeepSeek"
  style="--icon:url('/icons/deepseek/3f9c2a1b/vector.svg');width:24px;height:24px"></span>
```
```css
.model-icon-mask{display:inline-block;background-color:currentColor;-webkit-mask:var(--icon) center/contain no-repeat;
  mask:var(--icon) center/contain no-repeat}
```
mask 读 alpha 通道，适合单色剪影；彩色不用 mask。失败态：mask 404 时元素透明；
组件用一次 `Image()` 探测（或隐藏 `<img>` 的 onerror）标记失败并切字母块，不循环
重试；`@supports not (mask-image:...)` 退回固定墨色 64 px WebP/PNG `<img>`。不为
明暗主题发两套请求；服务页下载仍提供显式墨色栅格，避免用户拿到依赖页面颜色的图。
### 4.4 格式顺序、CLS 与 Pages
| 场景 | source 顺序 |
| --- | --- |
| 有矢量、彩色 | SVG → WebP → PNG |
| 有矢量、单色 | mask 用 SVG；`<img>` fallback 用 64 WebP/PNG |
| 仅栅格 | AVIF → WebP → PNG（AVIF 96.6%、WebP 97.3%，PNG 兜底） |
| 复杂/SVG >8 KB | WebP → PNG（`preferRaster`，manifest 记原因） |

`<source type>` 只做格式能力选择，不做网络错误恢复：SVG source 404 不会自动换
WebP；构建检查必须保证路径存在。AVIF 不作为品牌 mark 的显示默认（实测 lossless
更大、q60 有损），主要服务下载页和仅栅格场景。`width/height` 必填 + `aspect-ratio:1`
保证图标 CLS 为 0；首屏不 lazy，首屏外 `loading="lazy"`，未加载的 lazy 图尺寸为 0，
会放大回流，所以尺寸尤其重要；`decoding="async"` 默认，除非图标必须与文字原子
呈现。通常文本是 LCP，不要 preload 图标；只有 hero logo 是 LCP 时才一个 URL
`fetchpriority="high"` + preload（Baseline 2024，旧浏览器忽略）。不要用
`content-visibility` 隐藏图标容器来“优化”首屏。

GitHub Pages **[已验证 S31/S32/S33/S34]**：站点 ≤1 GB、带宽软限 100 GB/月、部署
超时 10 分钟；MIME 来自 mime-db（750+ 类型），不能按文件/仓库自定义；mime-db 中
avif→`image/avif`、webp→`image/webp`、svg→`image/svg+xml`，AVIF 标记不可压缩、
WebP 未标记可压缩，SVG 可压缩。**[实测 S45]** `models.jixoai.com` 返回 HTTP/2、`cache-control:
max-age=600`、`vary: Accept-Encoding`；GitHub Support 明确所有 Pages 内容固定
10 分钟缓存、不可改。**AVIF/WebP 的线上 Content-Type 尚未在本仓库部署中实测**，
P0 验收必须 `curl -sI` 检查 `/icons/.../32.avif`、`32.webp`、`vector.svg`，不通过
就阻断；**[UNVERIFIED]**。`_headers` 在 Pages 无效，不要加。
## 5. 图标服务页与下载（问题 4）
`/icons/`：左栏按 iconName/displayName/vendor 搜索，按 vendor/kind/license 过滤；
主区实际尺寸预览、格式/尺寸/字节、明暗切换、来源与许可；右区矩阵（行=格式、
列=尺寸）+ 选择工具栏。SVG 是一个逻辑行/单元格，选任意尺寸只下载一次
`vector.svg`。URL 状态 `?icon=deepseek&sizes=64,128&formats=svg,webp` 可分享。

矩阵交互：点行头切整行、点列头切整列、点单元格切换、Shift+点/拖拽矩形范围
（`@ui-sdk/core` `createCellRange`）、方向键二维焦点（`createGridFocus`，一个 Tab
停靠点）、Space 切换、全选/清空/预设（Web UI 32/64/128 WebP+SVG；favicon
32/48/192 PNG；full lossless）。可访问性：caption、`th scope`、复选框可访问名、
`aria-live` 报数量/总字节、44px 点击区、非颜色-only 选中、可见焦点、
`prefers-reduced-motion`；1280/390、明暗、阿拉伯 RTL 各测；权限态 N/A 不伪造。

ZIP：**推荐 browser `client-zip`**（2.6.0，MIT，发布文件 7.9 KB raw / 约 3.2–3.6 KB
gzip **[实测 S40]**，流式、无依赖），懒加载只在点下载时 import。构建期预生成只
适合固定“全量包/按 vendor 包”，无法覆盖任意行列组合，存储/部署也变大。备选
`fflate` 34.3 KB raw/13.2 KB gzip、`JSZip` 97.8 KB min/28.4 KB gzip，均更大，不
作默认。默认 store（不压缩），SVG 可选 `CompressionStream("deflate-raw")`；下载前
显示文件数/总字节，>512 文件或 >25 MB 二次确认；ZIP 内附选中 manifest +
`LICENSE-lobe-icons` + `NOTICE`；文件名 `<iconName>-<size>.<format>`、
`<iconName>-vector.svg`；全部同源 fetch，无上传/无服务端打包/无第三方 CDN。

单图 Download 用 `<a download href="stablePath">`；Copy SVG 用 fetch text +
`navigator.clipboard.writeText`，失败显示只读文本框；Copy PNG 用 fetch blob +
`ClipboardItem({"image/png":blob})`，先 `ClipboardItem.supports("image/png")`，
不支持退回下载；`image/svg+xml` 不是剪贴板必需格式，不能假设可写 **[已验证 S24]**。
Canvas **只做预览和自定义 WebP/PNG**：从 SVG/512 WebP 画到目标尺寸，
`imageSmoothingQuality="high"`，`toBlob(type,quality)`，编码后校验 `blob.type`，
浏览器回退 PNG 就不能标 WebP **[已验证 S22]**。AVIF 编码不在保证路径（MDN 只承诺
PNG，许多浏览器支持 JPEG/WebP，未承诺 AVIF）；不打包 WASM 编码器，自定义 AVIF
明确提示用静态矩阵。自定义尺寸 16–1024 仅 WebP/PNG，标注“浏览器重绘，不属于优化
矩阵”，不写回静态文件。失败态：fetch 404→“图标暂不可用”+重试；canvas 污染
（同源理论上不会）→改用下载；ZIP 失败→保留选择可重试；剪贴板拒绝→文本框兜底。
## 6. vendor 与 iconName 正交（问题 5）
| 概念 | 含义 | 例子 |
| --- | --- | --- |
| `provider` | catalog 中发布条目的 API 宿主/转售商 | `openrouter`、`google-vertex`、`alibaba` |
| `vendor` | 创作模型的团队/公司 | `deepseek`、`anthropic`、`bytedance` |
| `iconName` | 具体图形键，可与 vendor 不同 | `claude`、`gpt`、`gemini`、`doubao` |

`iconName` 不含 vendor 语义；manifest 以 iconName 为主键，`vendorId` 只是默认归属/
过滤字段，`vendorIds[]` 支持多 vendor 复用。vendor 解析沿用 SITE-V2 §4.2：显式
override → id 命名空间 → family 最长前缀 → name/id token → 一方 provider 弱先验
→ `unknown`；**provider 不能单独决定 vendor，也不能决定 iconName**。模型 overlay
先解析 vendor/iconName 再查 manifest；缺图不是错误，错 vendor 的 mark 才是错误。

解耦：`vendors.json` 拥有 vendorId/显示名/别名/defaultIconName/允许的 iconNames[]；
`icon-registry.json` 拥有图形与许可；二者只通过 iconName 连接。新增 vendor 不要求
新增图标（可 generic/字母块）；新增图标也不要求新增 vendor。site-data 的
search/browse/detail 只带 `vendorId` + `iconName` 字符串，不内联 SVG/manifest/vendor
对象。服务页“按厂商过滤”是 build 时 join 的索引，不是把 vendor 写进图标真相。

缺图回退：`ModelIcon` 解析顺序 = 显式 iconName → vendor.defaultIconName → null；
null/未命中渲染字母块。盒子同尺寸/圆角，背景 `var(--muted)`、文字
`var(--muted-foreground)`；字母取当前 locale vendor 显示名首个 grapheme
（`Array.from(name)[0]`，不假设 ASCII，避免 toUpperCase 破坏阿拉伯/日文）；
`dir="auto"`，字母块不镜像；同行已有 vendor 名时 `aria-hidden="true"`，否则
`role="img"` + 本地化 aria-label。未知 vendor 用 `?` 或 Lucide `bot`，不要用某个
品牌 mark 充当“通用 AI”。回退只在渲染层，不隐藏模型行/价格/链接。

多语言/RTL：图标语言中立，一套文件服务所有 locale；SVG 内不放文字，`-text` 字标
默认不进 UI；alt/aria-label 用 i18n key（`model.logoAlt`），相邻文本已说明厂商时
`alt=""` 避免读屏重复。RTL 下图标在 inline-start（逻辑属性），品牌 mark **不镜像**；
只有方向性 UI 图标（chevron/arrow）用 `[dir="rtl"]` 镜像；价格/模型 id/尺寸数字
保持 `dir="ltr"`；阿拉伯 390 检查表头、字母块、下载按钮不溢出。字体不进入图标。
## 7. 性能预算（问题 6）
**[实测]** 20 个代表图标 × 8 尺寸平均值（§3.3）：

| 规模 | SVG | PNG | WebP | AVIF lossless | AVIF q60 | 单路径合计 | 双路径约 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 40 icons | 0.05 MB | 1.19 MB | 0.67 MB | 1.17 MB | 0.58 MB | **3.66 MB** | 7.3 MB |
| 64 icons | 0.08 MB | 1.90 MB | 1.07 MB | 1.87 MB | 0.93 MB | **5.85 MB** | 11.7 MB |
| 100 icons | 0.13 MB | 2.97 MB | 1.67 MB | 2.91 MB | 1.45 MB | **9.13 MB** | 18.3 MB |

加 10% 编码余量，64 个单路径约 6.4 MB、双路径约 12.8 MB，仍远低于 Pages 1 GB
和 10 分钟部署预算。全量 362 基名约 33–44 MB（双路径 66–88 MB），无 catalog
价值，不作默认。

| 路由 | 首屏图标上限 | 图标字节（gzip） | 请求数 | 备注 |
| --- | ---: | ---: | ---: | --- |
| Home | 12–16 | ≤30 KB | ≤16 | 12 个 SVG 约 8–11 KB；只 1 个 high |
| Browse | 12–20（其余 lazy） | 首屏 ≤30 KB，整页 ≤60 KB | 首屏 ≤20，整页 ≤64 | 50 行约 30 个不同 icon |
| Model | 2–3 | ≤5 KB | ≤3 | vendor + provider |
| Vendor | 2–4 | ≤6 KB | ≤4 | header + family |
| Icon service | 1–3 预览 | ≤10 KB | ≤3 | 索引 5–7 KB gzip，单图标 manifest 按需 |
| Hard ceiling | — | 单路由 60 KB | 单路由 64 | 触发阈值见下 |

普通页面**不加载** `icons/manifest.json`；Vite 插件把用到的 `IconRecord` 编进路由
chunk（约 2–5 KB gzip）。首页只用 SVG/WebP，不加载 AVIF 矩阵；不逐图标 preload。

| 方案 | 首屏字节 | 请求 | 结论 |
| --- | --- | --- | --- |
| 独立文件（推荐） | 12 个约 8–11 KB gzip | 12 | 独立缓存、服务页/下载复用、无构建魔法；**默认** |
| sprite | 64-icon sprite 约 44 KB gzip（全量） | 1 | 全量加载、单图更新整包失效；仅当首屏 >32 个 mark 或 >60 KB 时内联首屏子集，不 sprite 全库 |
| manifest 运行时按需 | 5–7 KB + 选中图标 | 1+N | 图标服务适合；普通页面用构建期虚拟模块，不运行时拉 manifest |

阈值：首屏不同 mark ≤32 且 ≤60 KB gzip → 独立文件；32–64 个且跨路由重复 →
先测量再评估首屏子集 sprite；>64 个或单图标 >80 KB → 拆页面/懒加载，不用
sprite 掩盖问题。任何方案都保留字母块 fallback 和稳定下载 URL。

验收：构建检查路由预算/manifest 索引/单文件上限/重复孤儿文件；Lighthouse 或
Playwright 在 1280/390、明暗、慢 4G 下 LCP ≤2.0 s、CLS <0.05、INP <200 ms，图标
CLS 单独为 0；网络面板无第三方 origin；图标服务首屏不请求未选中 variant；新增
iconName 未补 manifest/alias 时 `--check` 必须失败；删 vendor 后字母块仍通过。
## 8. 落地切片、接口与风险（问题 7）
### 8.1 与 site-v2 scaffold 的契约（只描述，不改代码）
```ts
type IconSize = 16|20|24|32|40|48|64|96|128;
type IconFormat = "svg"|"png"|"webp"|"avif"|"avif-q60";
interface IconVariant { format:IconFormat; size?:number; path:string; stablePath:string; bytes:number; sha256:string }
interface IconRecord { iconName:string; vendorId:string; vendorIds:string[]; kind:"brand"|"mono"|"generic";
  ink:"color"|"mono"; viewBox:string; sourceHash:string; formats:IconFormat[]; sizes:number[]; variants:IconVariant[];
  attribution:{license:string; copyright:string; source:string; notice:string; trademark:string} }
interface ModelIconProps { iconName?:string|null; vendorId:string; size:IconSize; priority?:boolean; decorative?:boolean; className?:string }
```
`site/plugins/model-icons.ts` 暴露 `virtual:model-icons`：`icons:
Record<string,IconRecord>`、`getIcon(iconName): IconRecord|undefined`；只包含
`site/src/**/*.tsx` 实际引用的 iconName；`buildStart` 校验字面量，`buildEnd` 输出
用量报告。`build-icons.mjs` 写 `site/public/icons/**`；`build-site-data.mjs` 只在
模型行带 vendorId/iconName，不内联图标。图标服务页运行时 fetch 索引与单图标
manifest；普通路由不 fetch。契约不变式：`ModelIcon` 在 dev/build/prerender/
hydration 产出相同 `<picture>`，没有 dev/build 两条路径。
### 8.2 P0 / P1 / P2
| 阶段 | 范围 | 可独立验收 | 估算 |
| --- | --- | --- | --- |
| **P0** 基础可用 | 22 vendor 默认 + 约 10 代际 mark；32/64/128/512；PNG/WebP/SVG；索引+单图标 manifest；ModelIcon+字母块；许可证/NOTICE；`--check`；首屏 picture 接入 | 每个模型有 vendorId（可为 unknown）且渲染图标或字母块；每 iconName 有 SVG+WebP；无 404；CLS=0；首页 ≤30 KB gzip/≤16 请求；check 绿；390/1280 截图；无第三方请求 | 2–3 人日 |
| **P1** 完整服务 | ≤64 iconName；8 尺寸×5 格式；`/icons/` 搜索/过滤/矩阵/单图下载/复制；client-zip 懒加载；canvas WebP/PNG；a11y/失败态/证据 | 行列/单元格选择正确；ZIP 可打开且字节与 manifest 一致；复制/下载回退可用；键盘/读屏/44px；阿拉伯 390；三路由预算绿；Lighthouse 达标 | 4–6 人日 |
| **P2** 打磨扩展 | generation mark 补齐（Llama/Seed/Codestral，仅在有许可时）；可选固定包；CDN/长缓存；sprite 阈值评估；使用审计；旧 hash 清理 | 新增 mark 有 license/版权/商标；未授权项仍字母块；预算不回归；旧版本清理不 404；独立复核 | 2–3 人日 |
以上是 SITE-V2 slice 2/6 的图标子切片，不额外增加总范围；P0 先于页面批量接入，P1 与图标服务页同步，P2 在视觉/性能稳定后做。
### 8.3 风险与验收
| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 商标/许可 | 高：下架/法务 | MIT/CC0 逐项记录；提名性使用+NOTICE；自定义 mark 书面许可；takedown 替换流程 |
| 源覆盖/质量 | 中：缺图/错图 | 22 厂商 fixture；registry 审查；缺失回退不猜；复杂 SVG preferRaster |
| Pages MIME/缓存 | 中：AVIF/WebP 不显示或旧缓存 | P0 curl 验收；hash 路径+稳定别名；不依赖 `_headers` |
| 构建不可复现 | 中：哈希漂移 | 产物入库；固定 sharp/libvips/rsvg；check 失败而非静默重写 |
| 请求/字节膨胀 | 中：首屏慢 | 独立文件+lazy；≤16 请求；manifest 拆分；超阈值才评估 sprite |
| canvas/AVIF 现实 | 中：格式错标 | `blob.type` 校验；AVIF 只走静态矩阵；PNG/WebP fallback |
| 无障碍/RTL | 中：读屏重复/错误镜像 | alt 规则、`dir=auto`、品牌不镜像、阿拉伯 390 证据 |
| 映射漂移 | 中：新 vendor/model 无图 | check 覆盖率；unknown 上限；P2 审计 |

验收口径：每个非空 iconName 在 registry/manifest 中存在且有 SVG+至少一个栅格；
每个 vendor 有 defaultIconName 或明确 unknown，缺图不隐藏模型；所有 img 有
width/height，首屏不 lazy、首屏外 lazy；所有图标 URL 同源；`build-icons --check`、
build-site-data、site build、预算检查全绿；ZIP 在 macOS/Windows 解压通过且文件数/
哈希匹配；1280/390、明暗、ar RTL、加载/空/错/成功有证据，权限态 N/A 有说明；
文档实测数字可由 sources JSON 复现。
### 8.4 三个 Owner 决策
1. **registry 范围**：推荐 P0 22 vendor 默认 + 10 代际（约 32 个），P1 扩到 64；不建议全量 362。全量需接受约 33–44 MB（双路径 66–88 MB）和更大审查面。
2. **商标/法务口径**：推荐提名性使用 + NOTICE + takedown；若要求所有品牌 mark 先过法务，P0 只上通用/字母块，覆盖率下降并需单独排期。
3. **浏览器端有损/AVIF 转换**：推荐 canvas WebP/PNG + 静态 AVIF 矩阵，不引入 WASM AVIF 编码器；若要求网页内生成 AVIF，需额外 bundle 预算与降级设计。
## 附录：证据与来源
完整 URL、访问日期、验证状态与复现命令见 [`docs/ICONS-V2.sources.json`](ICONS-V2.sources.json)。核心来源：需求/前置设计 S01–S02；来源/许可 S03–S17；响应式/无障碍 S18–S26；Pages/缓存 S31–S34；构建 S27–S30；ZIP/canvas S22/S40–S42；浏览器支持 S35–S39（caniuse 2026-12-17，百分比会变化）；本地实测 S43（sharp 矩阵）、S44（LobeHub 包）、S45（线上响应头）。

**研究边界**：本文件没有修改 `site-v2/`、线上 `site/`、`dist/models.json`、CSV、
schema 或任何构建脚本；所有路径/类型是给 scaffold lane 的契约，不是已实现代码。
