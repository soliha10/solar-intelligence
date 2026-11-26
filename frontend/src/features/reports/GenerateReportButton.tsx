import { FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/AuthContext";
import { useDownloadReport, useGenerateReport } from "@/hooks/queries";

export interface GenerateReportButtonProps {
  inspectionId: number;
  disabled?: boolean;
}

/** Generates a PDF report and immediately offers it for download. */
export function GenerateReportButton({ inspectionId, disabled }: GenerateReportButtonProps) {
  const { can } = useAuth();
  const generate = useGenerateReport(inspectionId);
  const download = useDownloadReport();
  if (!can("report:generate")) return null;

  return (
    <Button
      variant="secondary"
      disabled={disabled}
      loading={generate.isPending || download.isPending}
      onClick={() =>
        generate.mutate(undefined, {
          onSuccess: (report) =>
            download.mutate(report, { onSuccess: () => toast.success(`${report.report_number}.pdf downloaded`) }),
        })
      }
    >
      {!generate.isPending && <FileText />}
      Generate PDF report
    </Button>
  );
}

