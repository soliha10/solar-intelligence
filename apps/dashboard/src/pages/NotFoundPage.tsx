import { Compass } from "lucide-react";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";

export default function NotFoundPage() {
  const t = useT();
  return (
    <EmptyState
      icon={Compass}
      title={t("page.notFound.title")}
      description={t("page.notFound.description")}
      action={
        <Button asChild variant="outline">
          <Link to="/">{t("page.notFound.back")}</Link>
        </Button>
      }
    />
  );
}
