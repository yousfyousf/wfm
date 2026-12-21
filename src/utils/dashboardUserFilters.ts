export type DashboardUserStatusFilter = 'all' | 'active' | 'banned';

export interface DashboardUserFilterRow {
  userKey: string;
  deviceId?: string;
  operatorName?: string;
  operatorPhone?: string;
  programName?: string;
  isBanned?: boolean;
}

export interface DashboardUserFilterOptions {
  search: string;
  status: DashboardUserStatusFilter;
  program: string;
  defaultProgram: string;
}

export const dashboardPhoneDigits = (value?: string): string =>
  String(value || '').replace(/\D/g, '').slice(-9);

export const getSyncOnlyDashboardUsers = <T extends DashboardUserFilterRow>(
  syncRequests: readonly T[],
  workspaces: readonly DashboardUserFilterRow[]
): T[] => syncRequests.filter((request) =>
  !workspaces.some((workspace) =>
    workspace.userKey === request.userKey ||
    (dashboardPhoneDigits(request.operatorPhone) &&
      dashboardPhoneDigits(request.operatorPhone) === dashboardPhoneDigits(workspace.operatorPhone))
  )
);

export const filterDashboardUserRows = <T extends DashboardUserFilterRow>(
  rows: readonly T[],
  options: DashboardUserFilterOptions
): T[] => {
  const query = options.search.trim().toLowerCase();
  return rows.filter((row) => {
    if (options.status === 'active' && row.isBanned) return false;
    if (options.status === 'banned' && !row.isBanned) return false;
    const program = (row.programName || '').trim() || options.defaultProgram;
    if (options.program !== 'ALL' && program !== options.program) return false;
    if (!query) return true;
    return [row.operatorName, row.operatorPhone, row.deviceId, row.userKey, program]
      .some((value) => String(value || '').toLowerCase().includes(query));
  });
};

export const countDashboardUserRows = (
  workspaces: readonly DashboardUserFilterRow[],
  syncOnlyUsers: readonly DashboardUserFilterRow[]
): { all: number; active: number; banned: number } => {
  const allRows = [...workspaces, ...syncOnlyUsers];
  const banned = allRows.filter((row) => Boolean(row.isBanned)).length;
  return { all: allRows.length, active: allRows.length - banned, banned };
};
