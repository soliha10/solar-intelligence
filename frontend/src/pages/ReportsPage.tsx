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

function GenerateReportModal({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [inspectionId, setInspectionId] = useState("");
  const inspections = useInspections({ page_size: 100, sort: "-inspection_date" });
  const generate = useGenerateReport(Number(inspectionId));
  const download = useDownloadReport();
  const options = (inspections.data?.items ?? [])
    .filter((i) => i.status !== "PROCESSING")
    .map((i) => ({ value: String(i.id), label: `${i.title} — ${i.plant.name} (${formatDate(i.inspection_date)})` }));

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Generate inspection report"
      description="Creates a PDF with plant and inspection details, defect statistics, locations, images, recommendations and maintenance status."
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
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
            Generate & download
          </Button>
        </>
      }
    >
      <Field label="Inspection" required>
        {(p) => (
          <Select
            {...p}
            value={inspectionId}
            onValueChange={setInspectionId}
            placeholder={inspections.isLoading ? "Loading inspections…" : "Select an inspection"}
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
  return (
    <>
      <PageHeader
        title="Reports"
        description="PDF inspection reports. Reports containing simulated diagnostics are marked as such inside the document."
        actions={
          can("report:generate") && (
            <Button onClick={() => setOpen(true)}>
              <FilePlus2 /> Generate report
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
