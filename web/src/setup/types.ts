// Shapes of GET /setup/checks and POST /setup/fixes/{id} (server/src/ScDataTunnel.Core/Setup/SetupModels.cs).

export type CheckStatus = "ok" | "failed" | "waiting" | "skipped";

export interface SetupFix {
  id: string;
  label: string;
  /** Asked before the fix is applied. */
  confirm: string;
}

export interface SetupCheck {
  id: string;
  status: CheckStatus;
  title: string;
  detail: string;
  manual: string[];
  fix: SetupFix | null;
}

export interface SetupReport {
  checks: SetupCheck[];
  /** First failed or waiting check, null when everything passes. */
  firstProblem: string | null;
  supported: boolean;
}

export interface SetupFixResult {
  ok: boolean;
  message: string;
  report?: SetupReport;
}
