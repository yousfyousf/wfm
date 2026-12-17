/** Dashboard telemetry types — extracted from OwnerDashboardView. */
import type {
  DashboardEventChange,
  DashboardReportSnapshot,
} from '../../utils/dashboardExcelExport';
export interface TelemetryEventItem {
  id?: string;
  eventId?: string;
  sqlRowId?: number;
  deviceId: string;
  operatorName: string;
  operatorPhone: string;
  actionSummary: string;
  actionType: string;
  version: string;
  timestamp: string;
  workOrder?: string;
  reportId?: string;
  changes?: DashboardEventChange[];
  report?: DashboardReportSnapshot;
  metadata?: Record<string, string | number | boolean>;
  ownerNotes?: string;
  editedAt?: string;
}

export interface EventEditDraft {
  operatorName: string;
  operatorPhone: string;
  actionType: string;
  workOrder: string;
  actionSummary: string;
  ownerNotes: string;
  contractor: string;
  reportType: string;
  location: string;
  reportIssue: string;
  assignmentIssue: string;
}

