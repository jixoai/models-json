"use client";

import { RefreshCwIcon, SearchIcon, XIcon } from "lucide-react";
import type { Ref } from "react";
import { ModelIdentity } from "@/components/model-identity";
import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxInputGroup,
  ComboboxItem,
  ComboboxList,
  ComboboxStatus,
  ComboboxTrigger,
} from "@/components/ui/combobox";
import type { SearchIndexRow } from "@/data/types";
import { useI18n } from "@/i18n";

function isSearchRow(value: unknown): value is SearchIndexRow {
  return (
    typeof value === "object" &&
    value !== null &&
    "provider" in value &&
    "id" in value &&
    "displayName" in value
  );
}

export interface ModelCompareComboboxProps {
  items: SearchIndexRow[];
  query: string;
  onQueryChange: (value: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (model: SearchIndexRow) => void;
  onSearchRequested: () => void;
  loading: boolean;
  error: Error | null;
  onRetry?: () => void;
  inputRef?: Ref<HTMLInputElement>;
}

export function ModelCompareCombobox({
  items,
  query,
  onQueryChange,
  open,
  onOpenChange,
  onSelect,
  onSearchRequested,
  loading,
  error,
  onRetry,
  inputRef,
}: ModelCompareComboboxProps) {
  const { t } = useI18n();
  return (
    <Combobox<SearchIndexRow>
      items={items}
      filter={null}
      value={null}
      inputValue={query}
      onInputValueChange={(value) => {
        onSearchRequested();
        onQueryChange(value);
      }}
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) onSearchRequested();
        onOpenChange(nextOpen);
      }}
      onValueChange={(value) => {
        if (isSearchRow(value)) onSelect(value);
      }}
      itemToStringLabel={(model) => (model ? model.displayName : "")}
      itemToStringValue={(model) =>
        model ? model.provider + "/" + model.id : ""
      }
      autoHighlight
      inputRef={inputRef}
    >
      <ComboboxInputGroup>
        <span className="pointer-events-none flex h-full items-center ps-2.5 text-muted-foreground">
          <SearchIcon className="size-4" aria-hidden="true" />
        </span>
        <ComboboxInput
          type="search"
          aria-label={t("calc.compareAddSearch")}
          placeholder={t("calc.compareAddPlaceholder")}
          onFocus={onSearchRequested}
        />
        {query ? (
          <button
            type="button"
            className="flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            aria-label={t("calc.clearQuery")}
            title={t("calc.clearQuery")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onQueryChange("")}
          >
            <XIcon className="size-3.5" aria-hidden="true" />
          </button>
        ) : null}
        <ComboboxTrigger
          aria-label={t("calc.compareAddPlaceholder")}
          className="me-1"
          title={t("calc.compareAddPlaceholder")}
        />
      </ComboboxInputGroup>

      <ComboboxContent>
        {loading ? (
          <ComboboxStatus role="status">{t("calc.loadingIndex")}</ComboboxStatus>
        ) : null}
        {error ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 px-2 py-2 text-xs text-muted-foreground">
            <span>{t("calc.indexError")}</span>
            {onRetry ? (
              <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                <RefreshCwIcon aria-hidden="true" />
                {t("common.retry")}
              </Button>
            ) : null}
          </div>
        ) : null}
        {items.length > 0 ? (
          <ComboboxList>
            {items.map((model) => (
              <ComboboxItem
                key={model.provider + "/" + model.id}
                value={model}
                aria-label={t("calc.compareAddOption", { name: model.displayName })}
              >
                <ModelIdentity
                  model={model}
                  size={24}
                  className="min-w-0 flex-1"
                  nameClassName="text-sm"
                  meta={model.provider + "/" + model.id}
                />
                <span
                  className="shrink-0 font-mono text-[0.6rem] text-muted-foreground"
                  aria-hidden="true"
                >
                  {model.kind}
                </span>
              </ComboboxItem>
            ))}
          </ComboboxList>
        ) : null}
        {!loading && !error && items.length === 0 ? (
          <ComboboxEmpty>{t("calc.compareNoMatches")}</ComboboxEmpty>
        ) : null}
      </ComboboxContent>
    </Combobox>
  );
}
