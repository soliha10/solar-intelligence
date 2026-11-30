import { Plus } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { PageHeader } from "@/components/common/layout-parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { useAuth } from "@/features/auth/AuthContext";
import { TaskDetailModal } from "@/features/maintenance/TaskDetailModal";
import { TaskFormModal } from "@/features/maintenance/TaskFormModal";
import { TasksTable } from "@/features/maintenance/TasksTable";
import { useT } from "@/i18n";

export default function MaintenancePage() {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const t = useT();
  const [params, setParams] = useSearchParams();
  const linkedTask = Number(params.get("task")) || null;
  const initial = Object.fromEntries(["status", "priority", "plant_id"].flatMap((k) => (params.get(k) ? [[k, params.get(k)!]] : [])));

  return (
    <>
      <PageHeader
        title={t("nav.maintenance")}
        description={t("page.maintenance.description")}
        actions={
          can("task:create") && (
            <Button onClick={() => setOpen(true)}>
              <Plus /> {t("page.maintenance.new")}
            </Button>
          )
        }
      />
      <Card>
        <TasksTable initialFilters={initial} />
      </Card>
      <TaskFormModal open={open} onOpenChange={setOpen} />
      {/* Deep link from a defect: /maintenance?task=<id> */}
      <TaskDetailModal
        taskId={linkedTask}
        onClose={() =>
          setParams((p) => {
            p.delete("task");
            return p;
          })
        }
      />
    </>
  );
}
