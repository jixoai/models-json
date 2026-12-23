import { ArrowUpRightIcon, BookOpenIcon, BracesIcon, DatabaseIcon, ImageIcon, SparklesIcon } from "lucide-react";
import { Link } from "react-router";
import { ModelIcon } from "@/components/model-icon";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DOCS_ARTIFACT_LINKS, DOCS_CONTENT, DOCS_WEBMCP_TOOLS } from "@/content/docs";
import { useI18n } from "@/i18n";
import { GITHUB_URL } from "@/lib/constants";
import { usePageMeta } from "@/lib/use-page-meta";

const CREATOR_MARKS = ["openai", "anthropic", "deepseek", "google", "mistral", "qwen", "minimax", "moonshotai", "x-ai", "z-ai", "meta", "nvidia"];
const AGENT_MARKS = ["claudecode", "codex", "geminicli", "cursor", "opencode", "githubcopilot", "cline", "antigravity", "amp", "kimi", "minimax", "zai", "pi", "hermesagent", "qwen", "kiro"];

export function DocsPage() {
  const { t, locale } = useI18n();
  usePageMeta(t("docs.metaTitle"), t("docs.metaDescription"));
  const content = DOCS_CONTENT[locale] ?? DOCS_CONTENT.en;
  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <Badge variant="outline" className="gap-1.5">
          <BookOpenIcon aria-hidden="true" />
          {t("nav.docs")}
        </Badge>
        <h1 className="text-3xl font-semibold tracking-tight">{content.title}</h1>
        <p className="max-w-3xl text-base text-muted-foreground">{content.lead}</p>
      </header>

      <section className="grid gap-4 md:grid-cols-2">
        {content.sections.map((section, index) => {
          const Icon = index === 0 ? DatabaseIcon : index === 1 ? BracesIcon : index === 2 ? ImageIcon : SparklesIcon;
          return (
            <Card key={section.heading} className="border-border/60 bg-card/60">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Icon aria-hidden="true" className="size-4 text-brand" />
                  {section.heading}
                </CardTitle>
                <CardDescription>{section.body}</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm text-muted-foreground">
                  {(section.points ?? []).map((point) => (
                    <li key={point} className="flex gap-2">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          );
        })}
      </section>

      <section id="docs-artifacts" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold tracking-tight">
          {locale === "zh-CN" ? "常用链接" : locale === "zh-TW" ? "常用連結" : locale === "ja" ? "主なリンク" : "Quick links"}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {DOCS_ARTIFACT_LINKS.map((link) => (
            <a
              key={link.label}
              href={link.href}
              {...(link.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
              className="group flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/40 px-3 py-2.5 transition-colors hover:bg-muted/50"
            >
              <span className="min-w-0">
                <span className="block truncate font-mono text-xs font-medium">{link.label}</span>
                <span className="block truncate text-xs text-muted-foreground">{link.note}</span>
              </span>
              <ArrowUpRightIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
            </a>
          ))}
        </div>
      </section>

      <section id="docs-marks" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold tracking-tight">
          {locale === "zh-CN" ? "品牌图标" : locale === "zh-TW" ? "品牌圖示" : locale === "ja" ? "ブランドアイコン" : "Creator marks"}
        </h2>
        <div className="flex flex-wrap gap-2">
          {CREATOR_MARKS.map((mark) => (
            <Link
              key={mark}
              to={"/icons/?icon=" + mark}
              className="inline-flex items-center gap-2 rounded-lg border border-border/60 bg-background/40 px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
            >
              <ModelIcon iconName={mark} vendorId={mark} name={mark} size={20} decorative />
              <span className="font-mono">{mark}</span>
            </Link>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {locale === "zh-CN"
            ? "图标来自 LobeHub Icons（MIT），完整矩阵与 ZIP 导出在图标服务中选择。"
            : locale === "zh-TW"
              ? "圖示來自 LobeHub Icons（MIT），完整矩陣與 ZIP 匯出在圖示服務中選擇。"
              : "Marks are from LobeHub Icons (MIT); choose sizes, formats and a ZIP export in the icon service."}
        </p>
        <section id="docs-agents" className="space-y-2 pt-2 scroll-mt-24">
        <h3 className="text-base font-semibold tracking-tight">
          {locale === "zh-CN" ? "主流 Agent 图标" : locale === "zh-TW" ? "主流 Agent 圖示" : "Agent marks"}
        </h3>
        <div className="flex flex-wrap gap-2">
          {AGENT_MARKS.map((mark) => (
            <Link
              key={mark}
              to={"/icons/?icon=" + mark}
              className="inline-flex items-center gap-2 rounded-lg border border-border/60 bg-background/40 px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
            >
              <ModelIcon iconName={mark} vendorId={mark} name={mark} size={20} decorative />
              <span className="font-mono">{mark}</span>
            </Link>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {locale === "zh-CN"
            ? "Agent 清单对齐 OpenSpec 支持的 tools，Logo 覆盖与元数据见 agents.json / agents.lite.json。"
            : locale === "zh-TW"
              ? "Agent 清單對齊 OpenSpec 支援的 tools，Logo 覆蓋與中繼資料見 agents.json / agents.lite.json。"
              : "The agent list follows OpenSpec supported tools; logo coverage and metadata ship in agents.json / agents.lite.json."}
        </p>
        </section>
      </section>

      <section id="webmcp" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold tracking-tight">
          WebMCP
        </h2>
        <Card className="border-border/60 bg-card/60">
          <CardContent className="space-y-3 pt-4 text-sm text-muted-foreground">
            <p>
              {locale === "zh-CN"
                ? "当浏览器暴露 document.modelContext 时，页面会注册以下只读 WebMCP 工具，供浏览器代理直接搜索模型、读取详情、比较成本与目录元数据："
                : "When the browser exposes document.modelContext, the page registers read-only WebMCP tools so browser agents can search models, read details, compare costs and inspect catalog metadata:"}
            </p>
            <div className="flex flex-wrap gap-2">
              {DOCS_WEBMCP_TOOLS.map((tool) => (
                <code key={tool} className="rounded-md border border-border/60 bg-background/60 px-2 py-1 text-xs">
                  {tool}
                </code>
              ))}
            </div>
            <p className="text-xs">
              {locale === "zh-CN"
                ? "不支持的浏览器不会执行注册，站点行为保持不变；更多机器可读入口见 "
                : "Unsupported browsers skip registration and the site behaves normally; see "}
              <a className="font-medium text-foreground underline-offset-2 hover:underline" href="/llms.txt">/llms.txt</a>
              {" · "}
              <a className="font-medium text-foreground underline-offset-2 hover:underline" href={GITHUB_URL} target="_blank" rel="noreferrer">
                GitHub
              </a>
            </p>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
