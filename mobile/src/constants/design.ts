export const Colors = {
  primary: "#1D4ED8",
  primaryDark: "#1E40AF",
  primarySoft: "#EFF6FF",
  primaryBorder: "#BFDBFE",
  background: "#F8FAFC",
  surface: "#FFFFFF",
  surfaceMuted: "#F1F5F9",
  border: "#E2E8F0",
  text: "#0F172A",
  textSecondary: "#475569",
  textMuted: "#94A3B8",
  success: "#059669",
  successSoft: "#ECFDF5",
  warning: "#D97706",
  warningSoft: "#FFFBEB",
  danger: "#DC2626",
  dangerSoft: "#FEF2F2",
  info: "#0284C7",
  infoSoft: "#F0F9FF",
  purple: "#7C3AED",
  purpleSoft: "#F5F3FF",
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
};

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 999,
};

export function getStatusStyle(status: string): {
  label: string;
  bg: string;
  fg: string;
} {
  switch (status) {
    case "CHECKED_IN":
      return { label: "Checked In", bg: Colors.successSoft, fg: Colors.success };
    case "CHECKED_OUT":
      return { label: "Checked Out", bg: Colors.primarySoft, fg: Colors.primary };
    case "LATE":
      return { label: "Late", bg: Colors.warningSoft, fg: Colors.warning };
    case "ON_LEAVE":
      return { label: "On Leave", bg: Colors.purpleSoft, fg: Colors.purple };
    case "ABSENT":
      return { label: "Absent", bg: Colors.dangerSoft, fg: Colors.danger };
    case "HOLIDAY":
      return { label: "Holiday", bg: Colors.infoSoft, fg: Colors.info };
    case "OFF_DAY":
      return { label: "Off Day", bg: Colors.surfaceMuted, fg: Colors.textSecondary };
    case "SCHEDULED":
      return { label: "Scheduled", bg: Colors.primarySoft, fg: Colors.primary };
    case "NOT_CHECKED_IN":
      return { label: "Not Checked In", bg: Colors.surfaceMuted, fg: Colors.textSecondary };
    case "COMPLETED":
      return { label: "Completed", bg: Colors.successSoft, fg: Colors.success };
    case "IN_PROGRESS":
      return { label: "In Progress", bg: Colors.primarySoft, fg: Colors.primary };
    case "ON_HOLD":
      return { label: "On Hold", bg: Colors.warningSoft, fg: Colors.warning };
    case "NOT_STARTED":
      return { label: "Not Started", bg: Colors.surfaceMuted, fg: Colors.textSecondary };
    case "SUBMITTED":
      return { label: "Submitted", bg: Colors.successSoft, fg: Colors.success };
    case "UNLOCKED":
      return { label: "Unlocked", bg: Colors.warningSoft, fg: Colors.warning };
    case "LOCKED":
      return { label: "Locked", bg: Colors.dangerSoft, fg: Colors.danger };
    case "DRAFT":
      return { label: "Draft", bg: Colors.infoSoft, fg: Colors.info };
    case "APPROVED":
      return { label: "Approved", bg: Colors.successSoft, fg: Colors.success };
    case "REJECTED":
      return { label: "Rejected", bg: Colors.dangerSoft, fg: Colors.danger };
    case "PENDING":
      return { label: "Pending", bg: Colors.warningSoft, fg: Colors.warning };
    default:
      return { label: status.replace(/_/g, " "), bg: Colors.surfaceMuted, fg: Colors.textSecondary };
  }
}

export function formatMinutes(minutes: number): string {
  if (!minutes || minutes <= 0) return "0h 0m";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m`;
}
