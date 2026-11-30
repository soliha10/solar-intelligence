import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { PageHeader } from "@/components/common/layout-parts";
import { Card } from "@/components/ui/primitives";
import { DefectsTable } from "@/features/defects/DefectsTable";
import { useT } from "@/i18n";

const URL_KEYS = ["severity", "status", "defect_type", "plant_id", "inspection_id", "detection_source", "search"];

export default function DefectsPage() {
  const [params] = useSearchParams();
  const t = useT();
  const initial = useMemo(() => {
    const out: Record<string, string> = {};
    for (const k of URL_KEYS) {
      const v = params.get(k);
      if (v) out[k] = v;
    }
    return out;
  }, [params]);

  return (
    <>
      <PageHeader
        title={t("nav.defects")}
        description={t("page.defects.description")}
      />
      <Card>
        {/* Re-mount when URL filters change (e.g. navigating from a dashboard link). */}
        <DefectsTable key={params.toString()} initialFilters={initial} />
      </Card>
    </>
  );
}
