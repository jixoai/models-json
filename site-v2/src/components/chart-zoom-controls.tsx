import { RotateCcwIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";

export function ChartZoomControls({
  zoomIn,
  zoomOut,
  resetView,
  canZoomIn,
  canZoomOut,
  atDefault,
}: {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  canZoomIn: boolean;
  canZoomOut: boolean;
  atDefault: boolean;
}) {
  const { t } = useI18n();
  return (
    <div
      role="group"
      aria-label={t("chart.controls")}
      className="inline-flex shrink-0 items-center gap-1"
    >
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        className="size-9 sm:size-7"
        aria-label={t("chart.zoomOut")}
        title={t("chart.zoomOut")}
        onClick={zoomOut}
        disabled={!canZoomOut}
      >
        <ZoomOutIcon aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        className="size-9 sm:size-7"
        aria-label={t("chart.zoomIn")}
        title={t("chart.zoomIn")}
        onClick={zoomIn}
        disabled={!canZoomIn}
      >
        <ZoomInIcon aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        className="size-9 sm:size-7"
        aria-label={t("chart.resetView")}
        title={t("chart.resetView")}
        onClick={resetView}
        disabled={atDefault}
      >
        <RotateCcwIcon aria-hidden="true" />
      </Button>
    </div>
  );
}
