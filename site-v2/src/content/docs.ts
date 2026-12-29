// Localized documentation content for /docs/. Kept as plain data so the docs
// page stays readable and every locale can be reviewed side by side.

export interface DocsSection {
  heading: string;
  body: string;
  points?: string[];
}

export interface DocsContent {
  title: string;
  lead: string;
  sections: DocsSection[];
}

export interface DocsLink {
  label: string;
  href: string;
  note: string;
}

export const DOCS_CONTENT: Record<string, DocsContent> = {
  en: {
    title: "Documentation",
    lead: "A compact guide to the public catalog: downloadable artifacts, pricing semantics, data provenance, the icon service, and machine-readable endpoints for agents.",
    sections: [
      {
        heading: "Catalog artifacts",
        body: "Everything on this site is generated from the creator-only catalog. snapshots are deterministic for fixed upstream bytes and are published as a GitHub Release with checksums.",
        points: [
          "models.json — full schema-v1 catalog with every creator model and price line.",
          "models.lite.json — newest three dated models per provider.",
          "models.csv / models.lite.csv — RFC 4180 CSV views with the column sidecar.",
          "schemas, transparent icon packs (SVG and WebP) and SHA256SUMS.txt are attached to each release.",
        ],
      },
      {
        heading: "Pricing model",
        body: "The comparator uses the published input, cache-read and output prices. Cache hit rate is editable per model and defaults to a curated session estimate, not a provider SLA.",
        points: [
          "mixed input = hit rate × cache-read price + (1 − hit rate) × uncached input price.",
          "Session total sums context growth step by step; output accumulates into context and later steps cost more.",
          "Context tiers, long-context multipliers and official time-of-day tiers apply automatically.",
          "Daily USD reference rates power 17 display currencies; any pair can be overridden in the UI.",
        ],
      },
      {
        heading: "Icons and branding",
        body: "Creator marks come from LobeHub Icons (MIT) and ship as a committed SVG, PNG, WebP and AVIF matrix. The icon service lets you select sizes and formats, preview them, and export a ZIP in the browser. CI also publishes static full packs of every creator and agent mark as transparent SVG or 512 px WebP at /icons/packs/.",
        points: [
          "iconName identifies the creator mark; it is never inferred from the API provider.",
          "Every model page uses the creator mark with a neutral monogram fallback.",
        ],
      },
      {
        heading: "Capabilities and reasoning",
        body: "The catalog records web search, top-level system messages, mid-conversation system messages, structured output, tool calling and reasoning controls per model. Upstream facts come from models.dev and OpenRouter; provider standards for OpenAI, Anthropic and Google are documented in config/provider-capabilities.json.",
        points: [
          "webSearch, systemMessages and midConversationSystemMessages are booleans; unknown means not published, not false.",
          "reasoningModes lists toggle / effort / budget_tokens; reasoningEffort lists supported levels and optional default/mandatory; reasoningBudget holds min/max tokens.",
        ],
      },
      {
        heading: "Agents and APIs",
        body: "The site is static and same-origin only. Agents can read /llms.txt and /llms-full.txt, fetch the JSON data files directly, or use WebMCP tools when the browser exposes document.modelContext.",
        points: [
          "llms.txt — concise index of docs, data endpoints and key pages.",
          "WebMCP tools — search models, inspect a model, compare costs and read catalog metadata.",
          "No analytics, accounts or third-party requests at runtime.",
        ],
      },
    ],
  },
  "zh-CN": {
    title: "文档",
    lead: "公开模型目录的精简指南：可下载产物、计价语义、数据来源、图标服务，以及供智能体使用的机器可读入口。",
    sections: [
      {
        heading: "目录产物",
        body: "站点的全部数据来自 creator-only 目录。固定上游字节时构建结果完全确定，并通过 GitHub Release 连同校验和发布。",
        points: [
          "models.json — 完整的 schema v1 目录，包含每个创作者模型与价格线。",
          "models.lite.json — 每个 provider 保留最新三个带日期的模型。",
          "models.csv / models.lite.csv — RFC 4180 CSV 与列说明文件。",
          "Schema、透明图标包（SVG 与 WebP）和 SHA256SUMS.txt 随每个 release 附带。",
        ],
      },
      {
        heading: "计价模型",
        body: "比价器使用公开的输入、缓存读取与输出价格。缓存命中率可按模型独立编辑，默认值是整理的会话估算，而非厂家 SLA。",
        points: [
          "混合输入价 = 命中率 × 缓存读取价 + (1 − 命中率) × 未命中输入价。",
          "会话累计按上下文增长逐步求和；输出累加进上下文，后续步骤成本更高。",
          "上下文阶梯、长上下文倍率与官方分时段价格会自动生效。",
          "每日美元参考汇率支持 17 种显示货币，任意货币对可在界面中修改。",
        ],
      },
      {
        heading: "图标与品牌",
        body: "创作者图标来自 LobeHub Icons（MIT），以 SVG、PNG、WebP、AVIF 矩阵提交。图标服务支持选择尺寸与格式、预览，并在浏览器中导出 ZIP。CI 还在 /icons/packs/ 发布全部创作者与 Agent 图标的静态透明包，提供 SVG 向量包和 512 px WebP 包。",
        points: [
          "iconName 表示创作者标志，绝不从 API provider 推断。",
          "每个模型页面都使用创作者图标，缺失时回退为中性字母标识。",
        ],
      },
      {
        heading: "能力与思考等级",
        body: "目录会记录每个模型的联网搜索、顶层系统消息、对话中系统消息、结构化输出、工具调用与推理控制。上游事实来自 models.dev 与 OpenRouter；OpenAI、Anthropic、Google 的厂商标准记录在 config/provider-capabilities.json。",
        points: [
          "webSearch、systemMessages 与 midConversationSystemMessages 为布尔值；缺失表示上游未发布，不代表 false。",
          "reasoningModes 列出 toggle / effort / budget_tokens；reasoningEffort 列出支持等级及可选 default/mandatory；reasoningBudget 记录 min/max tokens。",
        ],
      },
      {
        heading: "智能体与接口",
        body: "站点是纯静态、同源数据。智能体可读取 /llms.txt 与 /llms-full.txt，直接获取 JSON 数据文件，或在浏览器支持 document.modelContext 时使用 WebMCP 工具。",
        points: [
          "llms.txt — 文档、数据端点与关键页面的简洁索引。",
          "WebMCP 工具 — 搜索模型、查看模型、比较成本、读取目录元数据。",
          "运行时没有分析、账号或第三方请求。",
        ],
      },
    ],
  },
  "zh-TW": {
    title: "文件",
    lead: "公開模型目錄的精簡指南：可下載產物、計價語意、資料來源、圖示服務，以及供智慧體使用的機器可讀入口。",
    sections: [
      {
        heading: "目錄產物",
        body: "網站的全部資料來自 creator-only 目錄。固定上游位元組時建置結果完全確定，並透過 GitHub Release 連同校驗和發佈。",
        points: [
          "models.json — 完整的 schema v1 目錄，包含每個創作者模型與價格線。",
          "models.lite.json — 每個 provider 保留最新三個帶日期的模型。",
          "models.csv / models.lite.csv — RFC 4180 CSV 與欄位說明檔。",
          "Schema、透明圖示包（SVG 與 WebP）和 SHA256SUMS.txt 隨每個 release 附帶。",
        ],
      },
      {
        heading: "計價模型",
        body: "比價器使用公開的輸入、快取讀取與輸出價格。快取命中率可按模型獨立編輯，預設值是整理的會話估算，而非廠商 SLA。",
        points: [
          "混合輸入價 = 命中率 × 快取讀取價 + (1 − 命中率) × 未命中輸入價。",
          "會話累計依上下文成長逐步求和；輸出累加進上下文，後續步驟成本更高。",
          "上下文階梯、長上下文倍率與官方分時段價格會自動生效。",
          "每日美元參考匯率支援 17 種顯示貨幣，任意貨幣對可在介面中修改。",
        ],
      },
      {
        heading: "圖示與品牌",
        body: "創作者圖示來自 LobeHub Icons（MIT），以 SVG、PNG、WebP、AVIF 矩陣提交。圖示服務支援選擇尺寸與格式、預覽，並在瀏覽器中匯出 ZIP。CI 也在 /icons/packs/ 發佈全部創作者與 Agent 圖示的靜態透明包，提供 SVG 向量包和 512 px WebP 包。",
        points: [
          "iconName 表示創作者標誌，絕不從 API provider 推斷。",
          "每個模型頁面都使用創作者圖示，缺失時回退為中性字母標識。",
        ],
      },
      {
        heading: "能力與思考等級",
        body: "目錄會記錄每個模型的聯網搜尋、頂層系統訊息、對話中系統訊息、結構化輸出、工具呼叫與推理控制。上游事實來自 models.dev 與 OpenRouter；OpenAI、Anthropic、Google 的廠商標準記錄在 config/provider-capabilities.json。",
        points: [
          "webSearch、systemMessages 與 midConversationSystemMessages 為布林值；缺失表示上游未發布，不代表 false。",
          "reasoningModes 列出 toggle / effort / budget_tokens；reasoningEffort 列出支援等級及可選 default/mandatory；reasoningBudget 記錄 min/max tokens。",
        ],
      },
      {
        heading: "智慧體與介面",
        body: "網站是純靜態、同源資料。智慧體可讀取 /llms.txt 與 /llms-full.txt，直接取得 JSON 資料檔，或在瀏覽器支援 document.modelContext 時使用 WebMCP 工具。",
        points: [
          "llms.txt — 文件、資料端點與關鍵頁面的簡潔索引。",
          "WebMCP 工具 — 搜尋模型、查看模型、比較成本、讀取目錄中繼資料。",
          "執行時沒有分析、帳號或第三方請求。",
        ],
      },
    ],
  },
  ja: {
    title: "ドキュメント",
    lead: "公開カタログの簡潔なガイド：ダウンロード可能な成果物、価格計算の意味、データの出所、アイコンサービス、エージェント向けの機械可読エンドポイント。",
    sections: [
      {
        heading: "カタログ成果物",
        body: "このサイトのすべてのデータは creator-only カタログから生成されます。上流バイトを固定すると結果は完全に再現可能で、GitHub Release とチェックサム付きで公開されます。",
        points: [
          "models.json — すべてのクリエイターのモデルと価格行を含む schema v1 カタログ。",
          "models.lite.json — 各プロバイダーの日付付き最新 3 モデル。",
          "models.csv / models.lite.csv — 列契約ファイル付きの RFC 4180 CSV。",
          "Schema、透過アイコンパック（SVG と WebP）、SHA256SUMS.txt は各リリースに同梱されます。",
        ],
      },
      {
        heading: "価格モデル",
        body: "比較ツールは公開された入力・キャッシュ読み取り・出力価格を使います。キャッシュヒット率はモデルごとに編集でき、既定値は整理されたセッション推定で SLA ではありません。",
        points: [
          "混合入力単価 = ヒット率 × キャッシュ読み取り単価 + (1 − ヒット率) × 未キャッシュ入力単価。",
          "セッション累計はコンテキストの増加をステップごとに合計；出力はコンテキストに加算され、後半ステップほど高くなります。",
          "コンテキスト段階、長文倍率、公式の時間帯価格は自動適用されます。",
          "毎日の USD 参考レートで 17 通貨を表示でき、任意のペアを画面で上書きできます。",
        ],
      },
      {
        heading: "アイコンとブランド",
        body: "クリエイターのマークは LobeHub Icons（MIT）由来で、SVG・PNG・WebP・AVIF のマトリクスとして保存されます。アイコンサービスはサイズと形式を選び、プレビューし、ブラウザで ZIP を書き出せます。CI はすべてのクリエイターとエージェントのマークを透明 SVG または 512 px WebP にまとめた静的パックを /icons/packs/ に公開します。",
        points: [
          "iconName はクリエイターのマークを表し、API provider から推測しません。",
          "モデルページは常にクリエイターマークを使い、欠落時はニュートラルな文字にフォールバックします。",
        ],
      },
      {
        heading: "能力と推論の強さ",
        body: "カタログはモデルごとにウェブ検索、トップレベルのシステムメッセージ、会話中のシステムメッセージ、構造化出力、ツール呼び出し、推論制御を記録します。上流の事実は models.dev と OpenRouter に由来し、OpenAI・Anthropic・Google の標準は config/provider-capabilities.json に文書化されます。",
        points: [
          "webSearch、systemMessages、midConversationSystemMessages は真偽値で、欠落は未公開を意味し false ではありません。",
          "reasoningModes は toggle / effort / budget_tokens、reasoningEffort は対応レベルと任意の default/mandatory、reasoningBudget は min/max トークンを示します。",
        ],
      },
      {
        heading: "エージェントと API",
        body: "サイトは静的で同一オリジンのみです。エージェントは /llms.txt と /llms-full.txt を読み、JSON データを直接取得するか、ブラウザが document.modelContext を公開していれば WebMCP ツールを利用できます。",
        points: [
          "llms.txt — ドキュメント、データエンドポイント、主要ページの簡潔な索引。",
          "WebMCP ツール — モデル検索、モデル詳細、コスト比較、カタログメタデータ取得。",
          "実行時の分析・アカウント・第三者リクエストはありません。",
        ],
      },
    ],
  },
  ko: {
    title: "문서",
    lead: "공개 카탈로그를 위한 간결한 안내서: 다운로드 산출물, 가격 계산 의미, 데이터 출처, 아이콘 서비스, 에이전트용 기계 판독 엔드포인트.",
    sections: [
      {
        heading: "카탈로그 산출물",
        body: "사이트의 모든 데이터는 creator-only 카탈로그에서 생성됩니다. 업스트림 바이트가 고정되면 결과는 결정적이며 GitHub Release와 체크섬으로 공개됩니다.",
        points: [
          "models.json — 모든 크리에이터 모델과 가격 라인이 포함된 schema v1 카탈로그.",
          "models.lite.json — 공급자별 날짜가 있는 최신 3개 모델.",
          "models.csv / models.lite.csv — 열 계약 파일이 포함된 RFC 4180 CSV.",
          "스키마, 투명 아이콘 팩(SVG 및 WebP), SHA256SUMS.txt가 각 릴리스에 첨부됩니다.",
        ],
      },
      {
        heading: "가격 모델",
        body: "비교기는 공개된 입력, 캐시 읽기, 출력 가격을 사용합니다. 캐시 적중률은 모델별로 편집할 수 있으며 기본값은 정리된 세션 추정치이지 공급자 SLA가 아닙니다.",
        points: [
          "혼합 입력가 = 적중률 × 캐시 읽기가 + (1 − 적중률) × 미캐시 입력가.",
          "세션 합계는 컨텍스트 증가를 단계별로 합산하며, 출력이 컨텍스트에 누적되어 뒤 단계가 더 비쌉니다.",
          "컨텍스트 구간, 장문 배율, 공식 시간대 가격이 자동 적용됩니다.",
          "일일 USD 참고 환율로 17개 통화를 표시하며 임의의 통화쌍을 화면에서 재정의할 수 있습니다.",
        ],
      },
      {
        heading: "아이콘과 브랜드",
        body: "크리에이터 마크는 LobeHub Icons(MIT)에서 제공되며 SVG, PNG, WebP, AVIF 매트릭스로 커밋됩니다. 아이콘 서비스에서 크기와 형식을 고르고 미리보기한 뒤 브라우저에서 ZIP으로 내보낼 수 있습니다. CI는 모든 크리에이터와 에이전트 마크를 투명 SVG 또는 512 px WebP로 묶은 정적 팩을 /icons/packs/에 게시합니다.",
        points: [
          "iconName은 크리에이터 마크를 나타내며 API provider에서 추론하지 않습니다.",
          "모든 모델 페이지는 크리에이터 마크를 사용하고 없으면 중립 문자로 대체합니다.",
        ],
      },
      {
        heading: "능력과 추론 노력",
        body: "카탈로그는 모델별 웹 검색, 최상위 시스템 메시지, 대화 중 시스템 메시지, 구조화 출력, 도구 호출, 추론 제어를 기록합니다. 업스트림 사실은 models.dev와 OpenRouter에서 오며 OpenAI, Anthropic, Google 표준은 config/provider-capabilities.json에 문서화됩니다.",
        points: [
          "webSearch, systemMessages, midConversationSystemMessages는 불리언이며 누락은 미공개를 뜻하며 false가 아닙니다.",
          "reasoningModes는 toggle / effort / budget_tokens, reasoningEffort는 지원 수준과 선택적 default/mandatory, reasoningBudget은 min/max 토큰을 기록합니다.",
        ],
      },
      {
        heading: "에이전트와 API",
        body: "사이트는 정적이며 동일 출처만 사용합니다. 에이전트는 /llms.txt와 /llms-full.txt를 읽고 JSON 데이터를 직접 가져오거나, 브라우저가 document.modelContext를 제공하면 WebMCP 도구를 사용할 수 있습니다.",
        points: [
          "llms.txt — 문서, 데이터 엔드포인트, 주요 페이지의 간결한 색인.",
          "WebMCP 도구 — 모델 검색, 모델 상세, 비용 비교, 카탈로그 메타데이터 조회.",
          "런타임에는 분석, 계정, 제3자 요청이 없습니다.",
        ],
      },
    ],
  },
  fr: {
    title: "Documentation",
    lead: "Un guide concis du catalogue public : artefacts téléchargeables, sémantique des prix, provenance des données, service d’icônes et points d’accès lisibles par les agents.",
    sections: [
      {
        heading: "Artefacts du catalogue",
        body: "Tout le site est généré à partir du catalogue creator-only. Les snapshots sont déterministes pour des octets upstream fixes et publiés en GitHub Release avec empreintes.",
        points: [
          "models.json — catalogue schema v1 complet avec chaque modèle et ligne de prix.",
          "models.lite.json — les trois modèles datés les plus récents par fournisseur.",
          "models.csv / models.lite.csv — vues CSV RFC 4180 avec le descripteur de colonnes.",
          "Les schémas, packs d’icônes transparents (SVG et WebP) et SHA256SUMS.txt sont joints à chaque release.",
        ],
      },
      {
        heading: "Modèle de prix",
        body: "Le comparateur utilise les prix publiés d’entrée, de lecture de cache et de sortie. Le taux de cache est modifiable par modèle et vaut par défaut une estimation de session, pas un SLA.",
        points: [
          "Entrée mixte = taux de cache × prix cache + (1 − taux) × prix d’entrée non cachée.",
          "Le total de session somme la croissance du contexte étape par étape ; la sortie s’accumule et les étapes tardives coûtent plus cher.",
          "Les paliers de contexte, multiplicateurs et paliers horaires officiels s’appliquent automatiquement.",
          "Les taux USD quotidiens couvrent 17 devises ; toute paire est modifiable dans l’interface.",
        ],
      },
      {
        heading: "Icônes et marques",
        body: "Les marques viennent de LobeHub Icons (MIT) et sont livrées en matrices SVG, PNG, WebP et AVIF. Le service d’icônes permet de choisir tailles et formats, de prévisualiser et d’exporter un ZIP dans le navigateur. La CI publie aussi des packs statiques complets de toutes les marques créateurs et agents en SVG transparent ou WebP 512 px dans /icons/packs/.",
        points: [
          "iconName identifie la marque du créateur, jamais le fournisseur d’API.",
          "Chaque page modèle affiche la marque, avec repli sur un monogramme neutre.",
        ],
      },
      {
        heading: "Capacités et effort de raisonnement",
        body: "Le catalogue enregistre par modèle la recherche web, les messages système de premier niveau, les messages système en cours de conversation, la sortie structurée, l’appel d’outils et les contrôles de raisonnement. Les faits proviennent de models.dev et OpenRouter ; les standards OpenAI, Anthropic et Google sont documentés dans config/provider-capabilities.json.",
        points: [
          "webSearch, systemMessages et midConversationSystemMessages sont des booléens ; absent signifie non publié, pas false.",
          "reasoningModes liste toggle / effort / budget_tokens ; reasoningEffort donne les niveaux et default/mandatory optionnels ; reasoningBudget donne min/max tokens.",
        ],
      },
      {
        heading: "Agents et API",
        body: "Le site est statique et same-origin uniquement. Les agents peuvent lire /llms.txt et /llms-full.txt, récupérer directement les fichiers JSON ou utiliser les outils WebMCP si le navigateur expose document.modelContext.",
        points: [
          "llms.txt — index concis des docs, points de données et pages clés.",
          "Outils WebMCP — rechercher un modèle, inspecter, comparer les coûts, lire les métadonnées.",
          "Aucun analytics, compte ni requête tierce à l’exécution.",
        ],
      },
    ],
  },
  de: {
    title: "Dokumentation",
    lead: "Ein kompakter Leitfaden für den öffentlichen Katalog: herunterladbare Artefakte, Preislogik, Datenherkunft, Icon-Service und maschinenlesbare Endpunkte für Agenten.",
    sections: [
      {
        heading: "Katalogartefakte",
        body: "Alle Inhalte entstehen aus dem creator-only Katalog. Snapshots sind bei festen Upstream-Bytes deterministisch und werden als GitHub Release mit Prüfsummen veröffentlicht.",
        points: [
          "models.json — vollständiger schema-v1 Katalog mit allen Modellen und Preiszeilen.",
          "models.lite.json — die drei neuesten datierten Modelle pro Anbieter.",
          "models.csv / models.lite.csv — RFC-4180-CSV mit Spaltenbeschreibung.",
          "Schemas, transparente Icon-Packs (SVG und WebP) und SHA256SUMS.txt liegen jedem Release bei.",
        ],
      },
      {
        heading: "Preismodell",
        body: "Der Vergleicher nutzt veröffentlichte Eingabe-, Cache-Lese- und Ausgabepreise. Die Cache-Trefferrate ist pro Modell editierbar und standardmäßig eine kuratierte Sitzungsschätzung, kein Anbieter-SLA.",
        points: [
          "Gemischter Input = Trefferrate × Cache-Preis + (1 − Rate) × uncached Input-Preis.",
          "Die Sitzungssumme addiert Kontextwachstum Schritt für Schritt; Ausgabe wächst in den Kontext und spätere Schritte kosten mehr.",
          "Kontextstufen, Langkontext-Multiplikatoren und offizielle Tageszeit-Stufen gelten automatisch.",
          "Tägliche USD-Referenzkurse decken 17 Anzeigewährungen ab; jedes Paar ist in der UI überschreibbar.",
        ],
      },
      {
        heading: "Icons und Marken",
        body: "Creator-Marken stammen aus LobeHub Icons (MIT) und liegen als SVG-, PNG-, WebP- und AVIF-Matrix vor. Der Icon-Service erlaubt Größen- und Formatwahl, Vorschau und ZIP-Export im Browser. Die CI veröffentlicht außerdem statische Komplettpakete aller Creator- und Agent-Marken als transparentes SVG oder 512-px-WebP unter /icons/packs/.",
        points: [
          "iconName bezeichnet die Creator-Marke und wird nie vom API-Provider abgeleitet.",
          "Jede Modellseite nutzt die Creator-Marke mit neutralem Monogramm-Fallback.",
        ],
      },
      {
        heading: "Fähigkeiten und Denkaufwand",
        body: "Der Katalog erfasst pro Modell Websuche, Systemnachrichten auf oberster Ebene, Systemnachrichten im Gesprächsverlauf, strukturierte Ausgabe, Tool-Aufrufe und Denksteuerung. Fakten stammen aus models.dev und OpenRouter; Standards für OpenAI, Anthropic und Google stehen in config/provider-capabilities.json.",
        points: [
          "webSearch, systemMessages und midConversationSystemMessages sind boolesch; fehlend heißt nicht veröffentlicht, nicht false.",
          "reasoningModes listet toggle / effort / budget_tokens; reasoningEffort nennt Stufen und optional default/mandatory; reasoningBudget enthält min/max Tokens.",
        ],
      },
      {
        heading: "Agenten und APIs",
        body: "Die Site ist statisch und same-origin. Agenten können /llms.txt und /llms-full.txt lesen, JSON-Dateien direkt laden oder WebMCP-Tools nutzen, wenn der Browser document.modelContext bereitstellt.",
        points: [
          "llms.txt — konziser Index zu Docs, Datenendpunkten und Kernseiten.",
          "WebMCP-Tools — Modelle suchen, Details abrufen, Kosten vergleichen, Metadaten lesen.",
          "Keine Analytics, Konten oder Drittanbieter-Anfragen zur Laufzeit.",
        ],
      },
    ],
  },
  ru: {
    title: "Документация",
    lead: "Краткое руководство по публичному каталогу: загружаемые артефакты, смысл расчёта цены, происхождение данных, сервис иконок и машиночитаемые точки входа для агентов.",
    sections: [
      {
        heading: "Артефакты каталога",
        body: "Все данные сайта строятся из creator-only каталога. Снимки детерминированы при фиксированных байтах источников и публикуются как GitHub Release с контрольными суммами.",
        points: [
          "models.json — полный каталог schema v1 с моделями и строками цен.",
          "models.lite.json — три самых новых датированных модели на провайдера.",
          "models.csv / models.lite.csv — CSV RFC 4180 с описанием колонок.",
          "Схемы, прозрачные пакеты иконок (SVG и WebP) и SHA256SUMS.txt прикладываются к каждому релизу.",
        ],
      },
      {
        heading: "Модель цен",
        body: "Калькулятор использует опубликованные цены входа, чтения кэша и выхода. Доля попаданий кэша редактируется для каждой модели и по умолчанию является оценкой сессии, а не SLA провайдера.",
        points: [
          "Смешанная цена входа = доля кэша × цена кэша + (1 − доля) × цена некэшированного входа.",
          "Сумма сессии пошагово суммирует рост контекста; вывод накапливается и поздние шаги дороже.",
          "Пороги контекста, множители длинного контекста и официальные тарифы по времени суток применяются автоматически.",
          "Ежедневные курсы USD обслуживают 17 валют отображения; любую пару можно изменить в интерфейсе.",
        ],
      },
      {
        heading: "Иконки и бренды",
        body: "Марки авторов взяты из LobeHub Icons (MIT) и поставляются матрицей SVG, PNG, WebP и AVIF. Сервис иконок позволяет выбирать размеры и форматы, просматривать и экспортировать ZIP в браузере. CI также публикует статические полные пакеты всех марок авторов и агентов в прозрачном SVG или WebP 512 px в /icons/packs/.",
        points: [
          "iconName обозначает марку автора и никогда не выводится из API-провайдера.",
          "Каждая страница модели использует марку автора с нейтральным фолбэком.",
        ],
      },
      {
        heading: "Возможности и усилие рассуждения",
        body: "Каталог фиксирует для каждой модели веб-поиск, системные сообщения верхнего уровня, системные сообщения посреди диалога, структурированный вывод, вызов инструментов и управление рассуждениями. Факты берутся из models.dev и OpenRouter; стандарты OpenAI, Anthropic и Google описаны в config/provider-capabilities.json.",
        points: [
          "webSearch, systemMessages и midConversationSystemMessages — булевы; отсутствие означает не опубликовано, а не false.",
          "reasoningModes перечисляет toggle / effort / budget_tokens; reasoningEffort — уровни и необязательные default/mandatory; reasoningBudget — min/max токенов.",
        ],
      },
      {
        heading: "Агенты и API",
        body: "Сайт статический и только same-origin. Агенты могут читать /llms.txt и /llms-full.txt, загружать JSON напрямую или использовать инструменты WebMCP, если браузер предоставляет document.modelContext.",
        points: [
          "llms.txt — краткий индекс документации, данных и ключевых страниц.",
          "Инструменты WebMCP — поиск моделей, просмотр, сравнение стоимости, метаданные каталога.",
          "Без аналитики, аккаунтов и сторонних запросов во время работы.",
        ],
      },
    ],
  },
  es: {
    title: "Documentación",
    lead: "Una guía compacta del catálogo público: artefactos descargables, semántica de precios, procedencia de datos, servicio de iconos y puntos de acceso legibles por agentes.",
    sections: [
      {
        heading: "Artefactos del catálogo",
        body: "Todo el sitio se genera desde el catálogo creator-only. Los snapshots son deterministas para bytes fijos de origen y se publican como GitHub Release con sumas de comprobación.",
        points: [
          "models.json — catálogo schema v1 completo con cada modelo y línea de precio.",
          "models.lite.json — los tres modelos fechados más recientes por proveedor.",
          "models.csv / models.lite.csv — vistas CSV RFC 4180 con el descriptor de columnas.",
          "Los esquemas, paquetes de iconos transparentes (SVG y WebP) y SHA256SUMS.txt se adjuntan a cada release.",
        ],
      },
      {
        heading: "Modelo de precios",
        body: "El comparador usa los precios publicados de entrada, lectura de caché y salida. La tasa de caché es editable por modelo y por defecto es una estimación de sesión, no un SLA.",
        points: [
          "Entrada mixta = tasa de caché × precio de caché + (1 − tasa) × precio de entrada sin caché.",
          "El total de sesión suma el crecimiento del contexto paso a paso; la salida se acumula y los pasos tardíos cuestan más.",
          "Los niveles de contexto, multiplicadores y franjas horarias oficiales se aplican automáticamente.",
          "Las tasas USD diarias cubren 17 monedas de visualización; cualquier par se puede sobrescribir en la interfaz.",
        ],
      },
      {
        heading: "Iconos y marca",
        body: "Las marcas provienen de LobeHub Icons (MIT) y se distribuyen en matrices SVG, PNG, WebP y AVIF. El servicio de iconos permite elegir tamaños y formatos, previsualizar y exportar un ZIP en el navegador. La CI también publica paquetes estáticos completos de todas las marcas de creadores y agentes como SVG transparente o WebP de 512 px en /icons/packs/.",
        points: [
          "iconName identifica la marca del creador y nunca se infiere del proveedor de API.",
          "Cada página de modelo usa la marca del creador con un monograma neutro como respaldo.",
        ],
      },
      {
        heading: "Capacidades y esfuerzo de razonamiento",
        body: "El catálogo registra por modelo búsqueda web, mensajes de sistema de nivel superior, mensajes de sistema a mitad de conversación, salida estructurada, llamadas a herramientas y controles de razonamiento. Los hechos provienen de models.dev y OpenRouter; los estándares de OpenAI, Anthropic y Google están documentados en config/provider-capabilities.json.",
        points: [
          "webSearch, systemMessages y midConversationSystemMessages son booleanos; ausente significa no publicado, no false.",
          "reasoningModes lista toggle / effort / budget_tokens; reasoningEffort enumera niveles y default/mandatory opcionales; reasoningBudget contiene min/max tokens.",
        ],
      },
      {
        heading: "Agentes y API",
        body: "El sitio es estático y solo same-origin. Los agentes pueden leer /llms.txt y /llms-full.txt, obtener los JSON directamente o usar herramientas WebMCP si el navegador expone document.modelContext.",
        points: [
          "llms.txt — índice conciso de docs, datos y páginas clave.",
          "Herramientas WebMCP — buscar modelos, inspeccionar, comparar costos y leer metadatos.",
          "Sin analítica, cuentas ni peticiones de terceros en tiempo de ejecución.",
        ],
      },
    ],
  },
  ar: {
    title: "الوثائق",
    lead: "دليل موجز للفهرس العام: المخرجات القابلة للتنزيل، دلالات حساب الأسعار، مصادر البيانات، خدمة الأيقونات، ونقاط وصول مقروءة للوكلاء.",
    sections: [
      {
        heading: "مخرجات الفهرس",
        body: "تُبنى جميع بيانات الموقع من فهرس creator-only. اللقطات حتمية عند تثبيت بايتات المصدر وتُنشر كـ GitHub Release مع بصمات التحقق.",
        points: [
          "models.json — فهرس schema v1 الكامل لكل نموذج وسطر سعر.",
          "models.lite.json — أحدث ثلاثة نماذج مؤرخة لكل مزود.",
          "models.csv / models.lite.csv — ملفات CSV وفق RFC 4180 مع وصف الأعمدة.",
          "المخططات وحزم الأيقونات الشفافة (SVG وWebP) و SHA256SUMS.txt مرفقة بكل إصدار.",
        ],
      },
      {
        heading: "نموذج التسعير",
        body: "تستخدم المقارنة أسعار الإدخال وقراءة الذاكرة المؤقتة والإخراج المنشورة. نسبة إصابة الذاكرة قابلة للتعديل لكل نموذج، والقيمة الافتراضية تقدير لجلسة وليست اتفاقية مستوى خدمة.",
        points: [
          "سعر الإدخال المختلط = نسبة الإصابة × سعر الذاكرة + (1 − النسبة) × سعر الإدخال غير المخزن.",
          "إجمالي الجلسة يجمع نمو السياق خطوة بخطوة؛ يتراكم الإخراج ويصبح كلفة الخطوات اللاحقة أعلى.",
          "تُطبق مستويات السياق والمضاعفات وأسعار أوقات اليوم الرسمية تلقائيًا.",
          "أسعار USD اليومية تغطي 17 عملة عرض، ويمكن تعديل أي زوج في الواجهة.",
        ],
      },
      {
        heading: "الأيقونات والعلامات",
        body: "علامات المنشئين من LobeHub Icons (MIT) وتُشحن كمصفوفة SVG وPNG وWebP وAVIF. تتيح خدمة الأيقونات اختيار الأحجام والصيغ والمعاينة وتصدير ZIP من المتصفح. وتنشر CI أيضاً حزماً ثابتة كاملة لجميع علامات المنشئين والوكلاء بصيغة SVG شفافة أو WebP بدقة 512 بكسل في ‎/icons/packs/‎.",
        points: [
          "يُعرّف iconName علامة المنشئ ولا يُستنتج من مزود API إطلاقًا.",
          "تستخدم كل صفحة نموذج علامة المنشئ مع بديل محايد عند غيابها.",
        ],
      },
      {
        heading: "القدرات وجهد الاستدلال",
        body: "يسجل الكتالوج لكل نموذج البحث على الويب ورسائل النظام العليا ورسائل النظام أثناء المحادثة والإخراج المنظم واستدعاء الأدوات وعناصر التحكم في الاستدلال. تأتي الحقائق من models.dev وOpenRouter، ومعايير OpenAI وAnthropic وGoogle موثقة في config/provider-capabilities.json.",
        points: [
          "webSearch وsystemMessages وmidConversationSystemMessages قيم منطقية؛ الغياب يعني غير منشور وليس false.",
          "reasoningModes يسرد toggle / effort / budget_tokens؛ وreasoningEffort يسرد المستويات وdefault/mandatory الاختياريين؛ وreasoningBudget يحمل min/max.",
        ],
      },
      {
        heading: "الوكلاء والواجهات",
        body: "الموقع ثابت ومحدود النطاق الذاتي. يمكن للوكلاء قراءة /llms.txt و /llms-full.txt أو جلب ملفات JSON مباشرة أو استخدام أدوات WebMCP عند توفر document.modelContext.",
        points: [
          "llms.txt — فهرس موجز للوثائق ونقاط البيانات والصفحات الرئيسية.",
          "أدوات WebMCP — البحث عن النماذج وفحصها ومقارنة التكاليف وقراءة البيانات الوصفية.",
          "لا تحليلات أو حسابات أو طلبات خارجية أثناء التشغيل.",
        ],
      },
    ],
  },
  "pt-BR": {
    title: "Documentação",
    lead: "Um guia conciso do catálogo público: artefatos para download, semântica de preços, procedência dos dados, serviço de ícones e endpoints legíveis por agentes.",
    sections: [
      {
        heading: "Artefatos do catálogo",
        body: "Todo o site é gerado a partir do catálogo creator-only. Os snapshots são determinísticos para bytes fixos de origem e publicados como GitHub Release com checksums.",
        points: [
          "models.json — catálogo schema v1 completo com cada modelo e linha de preço.",
          "models.lite.json — os três modelos datados mais recentes por provedor.",
          "models.csv / models.lite.csv — visões CSV RFC 4180 com o descritor de colunas.",
          "Esquemas, pacotes de ícones transparentes (SVG e WebP) e SHA256SUMS.txt acompanham cada release.",
        ],
      },
      {
        heading: "Modelo de preços",
        body: "O comparador usa os preços publicados de entrada, leitura de cache e saída. A taxa de cache é editável por modelo e o padrão é uma estimativa de sessão, não um SLA.",
        points: [
          "Entrada mista = taxa de cache × preço de cache + (1 − taxa) × preço de entrada sem cache.",
          "O total da sessão soma o crescimento do contexto passo a passo; a saída se acumula e passos tardios custam mais.",
          "Faixas de contexto, multiplicadores e faixas horárias oficiais são aplicados automaticamente.",
          "Taxas USD diárias cobrem 17 moedas de exibição; qualquer par pode ser sobrescrito na interface.",
        ],
      },
      {
        heading: "Ícones e marcas",
        body: "As marcas vêm do LobeHub Icons (MIT) e são entregues em matrizes SVG, PNG, WebP e AVIF. O serviço de ícones permite escolher tamanhos e formatos, visualizar e exportar um ZIP no navegador. A CI também publica pacotes estáticos completos de todas as marcas de criadores e agentes em SVG transparente ou WebP 512 px em /icons/packs/.",
        points: [
          "iconName identifica a marca do criador e nunca é inferido do provedor de API.",
          "Cada página de modelo usa a marca do criador com fallback em monograma neutro.",
        ],
      },
      {
        heading: "Capacidades e esforço de raciocínio",
        body: "O catálogo registra por modelo pesquisa na web, mensagens de sistema de nível superior, mensagens de sistema no meio da conversa, saída estruturada, chamadas de ferramentas e controles de raciocínio. Os fatos vêm de models.dev e OpenRouter; os padrões de OpenAI, Anthropic e Google estão documentados em config/provider-capabilities.json.",
        points: [
          "webSearch, systemMessages e midConversationSystemMessages são booleanos; ausente significa não publicado, não false.",
          "reasoningModes lista toggle / effort / budget_tokens; reasoningEffort lista níveis e default/mandatory opcionais; reasoningBudget contém min/max tokens.",
        ],
      },
      {
        heading: "Agentes e APIs",
        body: "O site é estático e apenas same-origin. Agentes podem ler /llms.txt e /llms-full.txt, buscar os JSON diretamente ou usar ferramentas WebMCP quando o navegador expõe document.modelContext.",
        points: [
          "llms.txt — índice conciso de docs, dados e páginas principais.",
          "Ferramentas WebMCP — buscar modelos, inspecionar, comparar custos e ler metadados.",
          "Sem analytics, contas ou requisições de terceiros em tempo de execução.",
        ],
      },
    ],
  },
  it: {
    title: "Documentazione",
    lead: "Una guida compatta al catalogo pubblico: artefatti scaricabili, semantica dei prezzi, provenienza dei dati, servizio icone e endpoint leggibili dagli agenti.",
    sections: [
      {
        heading: "Artefatti del catalogo",
        body: "Tutto il sito è generato dal catalogo creator-only. Gli snapshot sono deterministici per byte upstream fissi e pubblicati come GitHub Release con checksum.",
        points: [
          "models.json — catalogo schema v1 completo con ogni modello e riga di prezzo.",
          "models.lite.json — i tre modelli datati più recenti per provider.",
          "models.csv / models.lite.csv — viste CSV RFC 4180 con descrittore delle colonne.",
          "Schema, pacchetti di icone trasparenti (SVG e WebP) e SHA256SUMS.txt sono allegati a ogni release.",
        ],
      },
      {
        heading: "Modello di prezzo",
        body: "Il comparatore usa i prezzi pubblicati di input, lettura cache e output. Il tasso di cache è modificabile per modello e il default è una stima di sessione, non un SLA.",
        points: [
          "Input misto = tasso cache × prezzo cache + (1 − tasso) × prezzo input non in cache.",
          "Il totale sessione somma la crescita del contesto passo per passo; l’output accumula e i passi successivi costano di più.",
          "Scaglioni di contesto, moltiplicatori e fasce orarie ufficiali si applicano automaticamente.",
          "Tassi USD giornalieri coprono 17 valute di visualizzazione; ogni coppia è modificabile nell’interfaccia.",
        ],
      },
      {
        heading: "Icone e marchi",
        body: "I marchi provengono da LobeHub Icons (MIT) e sono distribuiti come matrici SVG, PNG, WebP e AVIF. Il servizio icone consente di scegliere dimensioni e formati, visualizzare in anteprima ed esportare uno ZIP dal browser. La CI pubblica anche pacchetti statici completi di tutti i marchi di creator e agent come SVG trasparente o WebP 512 px in /icons/packs/.",
        points: [
          "iconName identifica il marchio del creator e non viene mai dedotto dal provider API.",
          "Ogni pagina modello usa il marchio del creator con fallback a monogramma neutro.",
        ],
      },
      {
        heading: "Capacità e sforzo di ragionamento",
        body: "Il catalogo registra per ogni modello ricerca web, messaggi di sistema di primo livello, messaggi di sistema a metà conversazione, output strutturato, chiamate a strumenti e controlli di ragionamento. I fatti provengono da models.dev e OpenRouter; gli standard di OpenAI, Anthropic e Google sono documentati in config/provider-capabilities.json.",
        points: [
          "webSearch, systemMessages e midConversationSystemMessages sono booleani; assente significa non pubblicato, non false.",
          "reasoningModes elenca toggle / effort / budget_tokens; reasoningEffort elenca livelli e default/mandatory opzionali; reasoningBudget contiene min/max token.",
        ],
      },
      {
        heading: "Agenti e API",
        body: "Il sito è statico e solo same-origin. Gli agenti possono leggere /llms.txt e /llms-full.txt, scaricare direttamente i JSON o usare gli strumenti WebMCP se il browser espone document.modelContext.",
        points: [
          "llms.txt — indice conciso di docs, dati e pagine chiave.",
          "Strumenti WebMCP — cerca modelli, ispeziona, confronta costi, leggi metadati.",
          "Nessuna analytics, account o richiesta di terze parti a runtime.",
        ],
      },
    ],
  },
};

export const DOCS_ARTIFACT_LINKS: DocsLink[] = [
  {
    label: "models.json",
    href: "https://github.com/jixoai/models-json/releases/latest/download/models.json",
    note: "Full schema-v1 catalog",
  },
  {
    label: "models.lite.json",
    href: "https://github.com/jixoai/models-json/releases/latest/download/models.lite.json",
    note: "Top-three dated models per provider",
  },
  {
    label: "models.csv",
    href: "https://github.com/jixoai/models-json/releases/latest/download/models.csv",
    note: "RFC 4180 CSV view",
  },
  {
    label: "models.lite.csv",
    href: "https://github.com/jixoai/models-json/releases/latest/download/models.lite.csv",
    note: "Lite CSV view",
  },
  {
    label: "models.csv.columns.json",
    href: "https://github.com/jixoai/models-json/releases/latest/download/models.csv.columns.json",
    note: "CSV column contract",
  },
  {
    label: "models-catalog.schema.json",
    href: "https://github.com/jixoai/models-json/releases/latest/download/models-catalog.schema.json",
    note: "JSON Schema (draft 2020-12)",
  },
  {
    label: "agents.json",
    href: "https://github.com/jixoai/models-json/releases/latest/download/agents.json",
    note: "OpenSpec agent catalog with logo coverage",
  },
  {
    label: "agents.lite.json",
    href: "https://github.com/jixoai/models-json/releases/latest/download/agents.lite.json",
    note: "10-20 frontier agents",
  },
  {
    label: "agents.schema.json",
    href: "https://github.com/jixoai/models-json/releases/latest/download/agents.schema.json",
    note: "Agent catalog JSON Schema",
  },
  {
    label: "patch.schema.json",
    href: "https://github.com/jixoai/models-json/releases/latest/download/patch.schema.json",
    note: "Consumer patch schema",
  },
  {
    label: "models-json-icons-svg.zip",
    href: "https://github.com/jixoai/models-json/releases/latest/download/models-json-icons-svg.zip",
    note: "Transparent SVG icon pack (creator and agent marks)",
  },
  {
    label: "models-json-icons-webp.zip",
    href: "https://github.com/jixoai/models-json/releases/latest/download/models-json-icons-webp.zip",
    note: "Transparent 512 px WebP icon pack (creator and agent marks)",
  },
  {
    label: "SHA256SUMS.txt",
    href: "https://github.com/jixoai/models-json/releases/latest/download/SHA256SUMS.txt",
    note: "Checksums for every asset",
  },
  {
    label: "llms.txt",
    href: "/llms.txt",
    note: "Agent index of docs and data",
  },
  {
    label: "WebMCP",
    href: "#webmcp",
    note: "Browser agent tools",
  },
];

export const DOCS_WEBMCP_TOOLS = [
  "search_models",
  "get_model_detail",
  "compare_model_cost",
  "get_catalog_info",
];
