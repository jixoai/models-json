import { RotateCcwIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/i18n";
import { FX_RATES, fxPairFor, overrideRate, rateBetween } from "@/pricing/pricing";

function formatRate(value: number): string {
  return String(Number(value.toPrecision(10)));
}

export function FxRateInput({
  sourceCurrency,
  displayCurrency,
  rates,
  onRatesChange,
  id = "fx-rate",
  className,
  inputClassName,
}: {
  sourceCurrency: string;
  displayCurrency: string;
  rates: Record<string, number>;
  onRatesChange: (rates: Record<string, number>) => void;
  id?: string;
  className?: string;
  inputClassName?: string;
}) {
  const { t } = useI18n();
  const fallbackId = useId();
  const inputId = id || "fx-" + fallbackId.replace(/[^a-zA-Z0-9_-]/g, "");
  const pair = fxPairFor(sourceCurrency, displayCurrency);
  const pairKey = pair.from + ":" + pair.to;
  const snapshotRate = rateBetween(pair.from, pair.to, FX_RATES);
  const currentRate = rateBetween(pair.from, pair.to, rates);
  const [draft, setDraft] = useState(() => formatRate(currentRate));
  const lastPairRef = useRef(pairKey);

  useEffect(() => {
    if (lastPairRef.current === pairKey) return;
    lastPairRef.current = pairKey;
    setDraft(formatRate(currentRate));
  }, [pairKey, currentRate]);

  const modified = Math.abs(currentRate - snapshotRate) > 1e-9;
  const label = t("calc.fxRateLabel", { from: pair.from, to: pair.to });

  return (
    <div className={"flex items-center gap-1.5 " + (className ?? "")}>
      <Label htmlFor={inputId} className="whitespace-nowrap text-[0.7rem] text-muted-foreground">
        {label}
      </Label>
      <Input
        id={inputId}
        type="number"
        inputMode="decimal"
        min="0.000001"
        step="0.000001"
        aria-label={label}
        value={draft}
        onChange={(event) => {
          const raw = event.target.value;
          setDraft(raw);
          const parsed = Number(raw);
          if (Number.isFinite(parsed) && parsed > 0) {
            onRatesChange(overrideRate(rates, pair.from, pair.to, parsed));
          }
        }}
        onBlur={() => {
          const parsed = Number(draft);
          if (!Number.isFinite(parsed) || parsed <= 0) {
            setDraft(formatRate(currentRate));
          }
        }}
        className={"price-figure h-8 w-24 shrink-0 px-2 " + (inputClassName ?? "")}
      />
      {modified ? (
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          title={t("calc.fxReset")}
          aria-label={t("calc.fxReset")}
          onClick={() => {
            onRatesChange({ ...FX_RATES });
            setDraft(formatRate(snapshotRate));
          }}
        >
          <RotateCcwIcon aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}
