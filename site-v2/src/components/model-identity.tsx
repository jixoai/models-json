import type { ReactNode } from "react";
import { ModelIcon } from "@/components/model-icon";
import type { IconSizeToken } from "@/lib/icons";
import { cn } from "@/lib/utils";

export interface ModelIdentityData {
  displayName: string;
  provider?: string | null;
  vendor?: string | null;
  iconName?: string | null;
}

export interface ModelIdentityProps {
  model: ModelIdentityData;
  size?: IconSizeToken;
  className?: string;
  iconClassName?: string;
  nameClassName?: string;
  /** Secondary line below the name (provider/id, source, etc.). */
  meta?: ReactNode;
  /** Inline content after the name, such as status badges. */
  children?: ReactNode;
}

/**
 * Canonical model mark + name pair for every model surface. Keeps the
 * creator icon and display name together instead of ad-hoc text labels.
 */
export function ModelIdentity({
  model,
  size = 20,
  className,
  iconClassName,
  nameClassName,
  meta,
  children,
}: ModelIdentityProps) {
  const iconLabel = model.vendor || model.provider || model.displayName;
  return (
    <span className={cn("flex min-w-0 items-center gap-2", className)}>
      <ModelIcon
        iconName={model.iconName}
        vendorId={model.vendor ?? model.provider}
        name={iconLabel}
        size={size}
        decorative
        className={cn("shrink-0", iconClassName)}
      />
      <span className="min-w-0 flex-1">
        <span className={cn("flex min-w-0 items-center gap-1.5", nameClassName)}>
          <span className="truncate">{model.displayName}</span>
          {children}
        </span>
        {meta ? (
          <span className="mt-0.5 block truncate font-mono text-[0.62rem] text-muted-foreground">
            {meta}
          </span>
        ) : null}
      </span>
    </span>
  );
}
