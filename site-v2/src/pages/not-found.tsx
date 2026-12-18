import { Link } from "react-router";
import { SearchTrigger } from "@/components/search/search-provider";
import { buttonVariants } from "@/components/ui/button";
import { EmptyPanel } from "@/components/state-panel";
import { useI18n } from "@/i18n";
import { usePageMeta } from "@/lib/use-page-meta";

export function NotFoundPage() {
  const { t } = useI18n();
  usePageMeta(t("notFound.metaTitle"), t("notFound.metaDescription"));
  return (
    <EmptyPanel
      title={t("notFound.title")}
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <SearchTrigger className="w-56" />
          <Link to="/models/" className={buttonVariants({ variant: "outline" })}>
            {t("common.browseModels")}
          </Link>
        </div>
      }
    >
      {t("notFound.body")}
    </EmptyPanel>
  );
}
