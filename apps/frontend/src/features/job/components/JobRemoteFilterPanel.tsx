import type { JobRemoteType } from '@codeshore/data-types';
import { JOB_REMOTE_TYPES, JOB_REMOTE_TYPE_LABELS } from '@codeshore/shared-utils';

import { useJobFilterStore } from '../jobFilterStore';

// Remote-work filter section. Multi-select: each button toggles one
// remote_type value, and no selection means 「不限」. Self-contained like
// JobLocationFilterPanel: reads/writes the job filter store directly.
export function JobRemoteFilterPanel() {
  const remoteTypes = useJobFilterStore(s => s.remoteTypes);
  const setRemoteTypes = useJobFilterStore(s => s.setRemoteTypes);

  const toggle = (value: JobRemoteType) => {
    const next = remoteTypes.includes(value)
      ? remoteTypes.filter(v => v !== value)
      : JOB_REMOTE_TYPES.filter(v => v === value || remoteTypes.includes(v));
    setRemoteTypes(next);
  };

  return (
    <section>
      <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold tracking-[0.15em] text-[#434653]">
        <span>遠端工作</span>
        {remoteTypes.length > 0 && <span className="size-1.5 rounded-full bg-[#003d92]" />}
      </div>
      <div className="flex overflow-hidden rounded-lg border border-[#c3c6d5]">
        {JOB_REMOTE_TYPES.map(value => {
          const active = remoteTypes.includes(value);
          return (
            <button
              key={value}
              type="button"
              aria-pressed={active}
              className={`flex-1 cursor-pointer py-1.5 text-sm font-bold transition-colors ${
                active ? 'bg-[#003d92] text-white' : 'bg-white text-[#434653] hover:bg-[#f4faff]'
              }`}
              onClick={() => toggle(value)}
            >
              {JOB_REMOTE_TYPE_LABELS[value]}
            </button>
          );
        })}
      </div>
    </section>
  );
}
