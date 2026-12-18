import * as React from "react";
import { cn } from "@/lib/utils";

// shadcn-style InputGroup: a single glass control that holds an input plus
// leading/trailing addons. Height is fixed at 44px so it aligns with the
// header's icon buttons and selects.
function InputGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="input-group"
      className={cn(
        "group/input-group relative flex h-11 w-full min-w-0 items-center rounded-xl border border-input bg-transparent transition-[color,box-shadow] outline-none focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-aria-invalid:border-destructive has-aria-invalid:ring-3 has-aria-invalid:ring-destructive/20 dark:bg-input/30 dark:has-aria-invalid:border-destructive/50",
        className,
      )}
      {...props}
    />
  );
}

function InputGroupAddon({
  className,
  align = "inline-start",
  ...props
}: React.ComponentProps<"div"> & { align?: "inline-start" | "inline-end" | "block-start" | "block-end" }) {
  const alignment =
    align === "inline-end"
      ? "ps-1 pe-2.5"
      : align === "block-start"
        ? "px-2.5 pt-2"
        : align === "block-end"
          ? "px-2.5 pb-2"
          : "ps-3 pe-1.5";
  return (
    <div
      data-slot="input-group-addon"
      data-align={align}
      className={cn(
        "flex h-full shrink-0 cursor-text items-center gap-1.5 text-sm text-muted-foreground",
        alignment,
        className,
      )}
      {...props}
    />
  );
}

function InputGroupInput({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      data-slot="input-group-control"
      className={cn(
        "h-full min-w-0 flex-1 border-0 bg-transparent px-1 text-base text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { InputGroup, InputGroupAddon, InputGroupInput };
