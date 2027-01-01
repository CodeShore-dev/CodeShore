import type { JobRemoteType } from '@codeshore/data-types';

export type CompanyFilterMode = 'include' | 'exclude';

export interface JobFilterSnapshotCompanyEntry {
  name: string;
  mode: CompanyFilterMode;
}

export interface JobFilterSnapshot {
  searchText: string;
  companyFilters: JobFilterSnapshotCompanyEntry[];
  salaryFilter: 'none' | 'excluding' | 'only';
  salaryAmount: {
    type: 'month' | 'year' | '';
    amount: number | null;
  };
  selectedLocations: string[];
  selectedTags: string[];
  excludedTags: string[];
  techOperator: 'and' | 'or';
  /**
   * 遠端工作型態篩選。可省略:這個欄位之前存下的快照沒有它,與空陣列同義
   * (不限)。
   */
  remoteTypes?: JobRemoteType[];
}

function compareCompanyFilters(
  a: JobFilterSnapshotCompanyEntry,
  b: JobFilterSnapshotCompanyEntry,
): number {
  if (a.name !== b.name) {
    return a.name < b.name ? -1 : 1;
  }
  if (a.mode !== b.mode) {
    return a.mode < b.mode ? -1 : 1;
  }
  return 0;
}

/**
 * Normalizes a `JobFilterSnapshot` so that two snapshots with the same
 * semantic content but different array ordering become structurally
 * identical (deep-equal). Pure function: does not mutate `snapshot` and
 * does not share array references with it.
 */
export function normalizeFilterSnapshot(
  snapshot: JobFilterSnapshot,
): JobFilterSnapshot {
  // An empty `remoteTypes` is dropped, so a snapshot saved before the field
  // existed and a new snapshot with no remote filter normalize the same.
  const { remoteTypes, ...rest } = snapshot;
  return {
    ...rest,
    ...(remoteTypes && remoteTypes.length > 0
      ? { remoteTypes: [...remoteTypes].sort() }
      : {}),
    searchText: snapshot.searchText.trim(),
    companyFilters: [...snapshot.companyFilters]
      .map(entry => ({ ...entry }))
      .sort(compareCompanyFilters),
    salaryAmount: { ...snapshot.salaryAmount },
    selectedLocations: [...snapshot.selectedLocations].sort(),
    selectedTags: [...snapshot.selectedTags].sort(),
    excludedTags: [...snapshot.excludedTags].sort(),
  };
}
