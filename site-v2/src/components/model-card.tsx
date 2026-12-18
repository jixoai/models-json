import { ArrowUpRightIcon } from "lucide-react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SearchIndexRow } from "@/data/types";
import { formatContext, formatCurrency } from "@/lib/format";
import { modelPath } from "@/lib/routes";

function monogram(name: string): string {
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function tierLabel(pricing: SearchIndexRow["pricing"]): string {
  const parts: string[] = [];
  const contextTiers = pricing?.tierCount ?? 0;
  const timeTiers = pricing?.timeTierCount ?? 0;
  if (contextTiers > 0) parts.push(contextTiers === 1 ? "1 tier" : contextTiers + " tiers");
  if (timeTiers > 0) parts.push("time-of-day");
  return parts.length > 0 ? parts.join(" · ") : "Baseline only";
}

export function ModelCard({ model }: { model: SearchIndexRow }) {
  const priced = Boolean(model.pricing && (model.pricing.input != null || model.pricing.output != null));
  const offPeakDefault = model.pricing?.defaultTimeTier === "off-peak";
  return (
    <Link
      to={modelPath(model.provider, model.id)}
      className="group rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Card className="model-card h-full transition-shadow group-hover:ring-foreground/20">
        <CardHeader>
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3">
            <span className="monogram" aria-hidden="true">{monogram(model.displayName)}</span>
            <div className="min-w-0">
              <CardTitle className="line-clamp-2 text-sm leading-snug">{model.displayName}</CardTitle>
              <p className="mt-0.5 truncate font-mono text-[0.6875rem] text-muted-foreground">
                {model.provider}/{model.id}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <Badge variant="outline" className="shrink-0 text-[0.625rem] uppercase tracking-wide">
                {model.kind}
              </Badge>
              {model.pricing?.peak ? (
                <Badge variant="secondary" className="shrink-0 text-[0.625rem]">
                  Peak ×{model.pricing.peakMultiplier ?? 2}
                </Badge>
              ) : null}
              <ArrowUpRightIcon
                className="size-3.5 text-muted-foreground transition-colors group-hover:text-foreground"
                aria-hidden="true"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">Context</p>
            <p className="price-figure">{formatContext(model.contextWindow)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Price tiers</p>
            <p className="price-figure">{tierLabel(model.pricing)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              {offPeakDefault ? "Off-peak input / 1M" : "Input / 1M"}
            </p>
            <p className="price-figure">
              {priced ? formatCurrency(model.pricing?.input ?? null, "USD") : "—"}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              {offPeakDefault ? "Off-peak output / 1M" : "Output / 1M"}
            </p>
            <p className="price-figure">
              {priced ? formatCurrency(model.pricing?.output ?? null, "USD") : "—"}
            </p>
          </div>
          {model.pricing?.peak ? (
            <>
              <div>
                <p className="text-xs text-muted-foreground">Peak input / 1M</p>
                <p className="price-figure">{formatCurrency(model.pricing.peak.input ?? null, "USD")}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Peak output / 1M</p>
                <p className="price-figure">{formatCurrency(model.pricing.peak.output ?? null, "USD")}</p>
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>
    </Link>
  );
}
