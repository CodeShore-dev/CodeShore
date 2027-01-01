import type { JobRemoteType } from '@codeshore/data-types';

/** All `job.remote_type` values, in display order. Must match the DB CHECK constraint. */
export const JOB_REMOTE_TYPES: readonly JobRemoteType[] = ['full', 'partial', 'none'];

/** Display label for each `job.remote_type` value. */
export const JOB_REMOTE_TYPE_LABELS: Record<JobRemoteType, string> = {
  full: '完全遠端',
  partial: '部分遠端',
  none: '無遠端',
};

export function isJobRemoteType(value: unknown): value is JobRemoteType {
  return typeof value === 'string' && (JOB_REMOTE_TYPES as readonly string[]).includes(value);
}

const FULL_REMOTE_PATTERN = /完全遠端|100\s*%\s*(遠端|remote)|fully\s+remote|full\s+remote/i;
const PARTIAL_REMOTE_PATTERN = /部分遠端|partial(ly)?\s+remote|hybrid/i;

/**
 * Classifies the remote-work text that a crawler extracts from a job detail
 * page into a `job.remote_type` value.
 *
 * - 104 shows a 「遠端工作」 row: 「完全遠端」, 「部分遠端，<note>」, or no value.
 * - Cake shows a row with a house icon: 「100% 遠端工作」 or 「部分遠端工作」,
 *   and no row at all when the job has no remote option.
 *
 * `null` means "the remote information was not found on the page", so the
 * caller must keep the stored value. Any other text that matches neither
 * pattern (including an empty string) means 'none'.
 */
export function parseRemoteType(raw: string | null | undefined): JobRemoteType | null {
  if (raw === null || raw === undefined) return null;
  if (FULL_REMOTE_PATTERN.test(raw)) return 'full';
  if (PARTIAL_REMOTE_PATTERN.test(raw)) return 'partial';
  return 'none';
}
