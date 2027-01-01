import type { JobRemoteType } from '@codeshore/data-types';
import { JOB_REMOTE_TYPE_LABELS } from '@codeshore/shared-utils';

interface JobRemoteBadgeProps {
  remoteType: JobRemoteType | null | undefined;
  iconSize?: string;
  className?: string;
}

// Remote-work label for the job meta row (next to location / salary).
// Renders nothing while remote_type is still NULL (not yet crawled).
export function JobRemoteBadge({
  remoteType,
  iconSize = '14px',
  className = 'inline-flex items-center gap-1',
}: JobRemoteBadgeProps) {
  if (!remoteType) return null;
  return (
    <span className={className}>
      <span className="material-symbols-outlined" style={{ fontSize: iconSize }}>
        {remoteType === 'none' ? 'apartment' : 'home_work'}
      </span>
      {JOB_REMOTE_TYPE_LABELS[remoteType]}
    </span>
  );
}
