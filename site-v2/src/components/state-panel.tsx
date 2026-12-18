import { AlertTriangleIcon, InboxIcon, RefreshCwIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";

export function LoadingPanel({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-8 w-52" />
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-24 w-full" />
      ))}
    </div>
  );
}

export function BrowseLoadingPanel({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="space-y-6">
      <span className="sr-only">{label}</span>
      <div className="space-y-3">
        <Skeleton className="h-9 w-44" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="h-16 w-full" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <Card key={index}>
            <CardContent className="space-y-4">
              <div className="flex items-start gap-3">
                <Skeleton className="size-9 shrink-0" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
                <Skeleton className="h-10" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function ErrorPanel({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: Error;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  return (
    <Card role="alert">
      <CardContent className="flex flex-col items-start gap-4 py-8">
        <span className="flex size-11 items-center justify-center rounded-full border border-border bg-muted/40">
          <AlertTriangleIcon className="size-5 text-muted-foreground" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-base font-medium">{title}</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">{t("common.errorBody")}</p>
          {import.meta.env.DEV ? (
            <details className="mt-3 text-xs text-muted-foreground">
              <summary>{t("common.technicalDetails")}</summary>
              <code className="mt-1 block break-all">{error.message}</code>
            </details>
          ) : null}
        </div>
        <Button variant="outline" onClick={onRetry}>
          <RefreshCwIcon aria-hidden="true" />
          {t("common.retry")}
        </Button>
      </CardContent>
    </Card>
  );
}

export function EmptyPanel({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Card className="border-dashed bg-transparent">
      <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
        <span className="flex size-10 items-center justify-center rounded-full border border-border bg-muted/40">
          <InboxIcon className="size-5 text-muted-foreground" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-base font-medium">{title}</h2>
          {children ? <div className="mt-1 text-sm text-muted-foreground">{children}</div> : null}
        </div>
        {action}
      </CardContent>
    </Card>
  );
}
