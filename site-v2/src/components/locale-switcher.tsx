import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LOCALES, useI18n } from "@/i18n";

export function LocaleSwitcher() {
  const { locale, setLocale, t } = useI18n();
  const items = LOCALES.map((entry) => ({ value: entry.code, label: entry.nativeName }));
  return (
    <div className="shrink-0">
      <Select items={items} value={locale} onValueChange={(value) => setLocale(value || "en")}>
        <SelectTrigger
          aria-label={t("nav.language")}
          title={t("nav.language")}
          className="h-11 w-[5.25rem] px-2 text-xs sm:w-[7.5rem] sm:text-sm"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value} lang={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
