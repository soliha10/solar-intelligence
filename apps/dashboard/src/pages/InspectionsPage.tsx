import { Plus } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/common/layout-parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { useAuth } from "@/features/auth/AuthContext";
import { InspectionFormModal } from "@/features/inspections/InspectionFormModal";
import { InspectionsTable } from "@/features/inspections/InspectionsTable";
import { useT } from "@/i18n";

export default function InspectionsPage() {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const t = useT();
  return (
    <>
      <PageHeader
        title={t("nav.inspections")}
        description={t("page.inspections.description")}
        actions={
          can("inspection:write") && (
            <Button onClick={() => setOpen(true)}>
              <Plus /> {t("page.inspections.new")}
            </Button>
          )
        }
      />
      <Card>
        <InspectionsTable />
      </Card>
      <InspectionFormModal open={open} onOpenChange={setOpen} />
    </>
  );
}
