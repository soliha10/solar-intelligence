import { FilePlus2 } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/common/layout-parts";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field } from "@/components/ui/form";
import { Card } from "@/components/ui/primitives";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/features/auth/AuthContext";
import { ReportsTable } from "@/features/reports/ReportsTable";
import { useDownloadReport, useGenerateReport, useInspections } from "@/hooks/queries";
import { formatDate } from "@/utils/format";
import { useT } from "@/i18n";

function GenerateReportModal({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [inspectionId, setInspectionId] = useState("");
  const t = useT();
  const inspections = useInspections({ page_size: 100, sort: "-inspection_date" });
  const generate = useGenerateReport(Number(inspectionId));
  const download = useDownloadReport();
  const options = (inspections.data?.items ?? [])
    .filter((i) => i.status !== "PROCESSING")
    .map((i) => ({ value: String(i.id), label: `${i.title} - ${i.plant.name} (${formatDate(i.inspection_date)})` }));

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t("page.reports.modal.title")}
      description={t("page.reports.modal.description")}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("comp.dialog.cancel")}
          </Button>
          <Button
            disabled={!inspectionId}
            loading={generate.isPending || download.isPending}
            onClick={() =>
              generate.mutate(undefined, {
                onSuccess: (report) => {
                  download.mutate(report);
                  onOpenChange(false);
                  setInspectionId("");
                },
              })
            }
          >
            {t("page.reports.modal.submit")}
          </Button>
        </>
      }
    >
      <Field label={t("page.reports.modal.inspection")} required>
        {(p) => (
          <Select
            {...p}
            value={inspectionId}
            onValueChange={setInspectionId}
            placeholder={inspections.isLoading ? t("page.reports.modal.loading") : t("page.reports.modal.placeholder")}
            options={options}
          />
        )}
      </Field>
    </Modal>
  );
}

export default function ReportsPage() {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const t = useT();
  return (
    <>
      <PageHeader
        title={t("nav.reports")}
        description={t("page.reports.description")}
        actions={
          can("report:generate") && (
            <Button onClick={() => setOpen(true)}>
              <FilePlus2 /> {t("page.reports.generate")}
            </Button>
          )
        }
      />
      <Card>
        <ReportsTable />
      </Card>
      <GenerateReportModal open={open} onOpenChange={setOpen} />
    </>
  );
}
