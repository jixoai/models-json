import { Link } from "react-router";
import { SearchTrigger } from "@/components/search/search-provider";
import { buttonVariants } from "@/components/ui/button";
import { EmptyPanel } from "@/components/state-panel";
import { usePageMeta } from "@/lib/use-page-meta";

export function NotFoundPage() {
  usePageMeta("Page not found — models-json", "The requested page is not part of the models-json site.");
  return (
    <EmptyPanel
      title="Page not found"
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <SearchTrigger className="w-56" />
          <Link to="/models/" className={buttonVariants({ variant: "outline" })}>
            Browse models
          </Link>
        </div>
      }
    >
      The path is not a canonical route. Search for a model or open the browse list.
    </EmptyPanel>
  );
}
