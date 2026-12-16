import { ArrowUpRightIcon } from "lucide-react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import type { SearchIndexRow } from "@/data/types";
import { formatContext, formatCurrency } from "@/lib/format";
import { modelPath } from "@/lib/routes";

function monogram(name: string): string {
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export function ModelCard({ model }: { model: SearchIndexRow }) {
  const priced = Boolean(model.pricing && (model.pricing.input != null || model.pricing.output != null));
  return (
    <Link
      to={modelPath(model.provider, model.id)}
      className="group rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Card className="model-card h-full bg-card/70 transition-shadow group-hover:ring-foreground/20">
        <CardHeader>
          <div className="flex items-start gap-3">
            <span className="monogram" aria-hidden="true">{monogram(model.displayName)}</span>
            <div className="min-w-0 flex-1">
              <CardTitle className="truncate text-sm">{model.displayName}</CardTitle>
              <p className="mt-0.5 truncate font-mono text-[0.6875rem] text-muted-foreground">
                {model.provider}/{model.id}
              </p>
            </div>
            <Badge variant="outline" className="text-[0.625rem] uppercase tracking-wide">{model.kind}</Badge>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <div>
            <p className="text-xs text-muted-foreground">Context</p>
            <p className="price-figure">{formatContext(model.contextWindow)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Price tiers</p>
            <p className="price-figure">{model.pricing?.tierCount ? model.pricing.tierCount : "Baseline only"}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Input / 1M</p>
            <p className="price-figure">
              {priced ? formatCurrency(model.pricing?.input ?? null, "USD") : "—"}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Output / 1M</p>
            <p className="price-figure">
              {priced ? formatCurrency(model.pricing?.output ?? null, "USD") : "—"}
            </p>
          </div>
        </CardContent>
        <CardFooter className="justify-between text-xs text-muted-foreground">
          <span>{priced ? "Baseline prices" : "Unpriced"}</span>
          <span className="inline-flex items-center gap-1 transition-colors group-hover:text-foreground">
            Open model
            <ArrowUpRightIcon className="size-3.5" aria-hidden="true" />
          </span>
        </CardFooter>
      </Card>
    </Link>
  );
}
