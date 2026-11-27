import { Badge } from "@/components/ui/badge";
import { STATUS_LABELS, STATUS_TONES } from "@/lib/status";
import type { ApplicationStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

export function StatusBadge({ status }: { status: ApplicationStatus }) {
  return (
    <Badge
      variant="outline"
      className={cn("border-transparent font-medium", STATUS_TONES[status])}
    >
      {STATUS_LABELS[status]}
    </Badge>
  );
}
