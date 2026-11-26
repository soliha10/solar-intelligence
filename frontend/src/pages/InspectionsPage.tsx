import { Plus } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/common/layout-parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { useAuth } from "@/features/auth/AuthContext";
import { InspectionFormModal } from "@/features/inspections/InspectionFormModal";
import { InspectionsTable } from "@/features/inspections/InspectionsTable";

export default function InspectionsPage() {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader
        title="Inspections"
        description="Drone inspection flights, uploaded imagery and diagnostics status across all plants."
        actions={
          can("inspection:write") && (
            <Button onClick={() => setOpen(true)}>
              <Plus /> New inspection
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
