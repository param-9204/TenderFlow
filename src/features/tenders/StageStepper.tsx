import type * as React from 'react';
import { fmtDate } from '@/lib/dates';
import { statusLabel } from '@/lib/status';
import { cn } from '@/lib/utils';
import { STAGES, type Tender } from '@/types/tender';
import { StageIcon, segmentStates } from '@/components/StageProgress';
import { useStages } from './api';

/** The stages left to right, grouped start / middle / final. Each step the user can see opens its tab. */
export function StageStepper({ tender: t, canOpen, onOpen }: { tender: Tender; canOpen: (tab: string) => boolean; onOpen: (tab: string) => void }) {
  const stages = useStages(t.id);
  const currentStatus = stages.data?.find((s) => s.stage_key === t.current_stage)?.status ?? null;
  const states = segmentStates({ overall_status: t.overall_status, current_stage: t.current_stage, current_stage_status: currentStatus });

  return (
    <ol className="grid grid-cols-2 gap-y-3 sm:grid-cols-3 lg:grid-cols-5" aria-label="Tender stages">
      {STAGES.map((s, i) => {
        const inst = stages.data?.find((x) => x.stage_key === s.key);
        const st = states[i];
        const isCurrent = st === 'current' || st === 'attention' || st === 'stopped';
        return (
          <li key={s.key} className="relative min-w-0" aria-current={isCurrent ? 'step' : undefined}>
            {/* connector to the next step */}
            {i < STAGES.length - 1 && (
              <span className={cn('absolute top-[7px] right-0 left-6 hidden h-0.5 lg:block', st === 'done' ? 'bg-accent' : 'bg-border')} aria-hidden />
            )}
            <StepWrapper open={canOpen(s.tab) ? () => onOpen(s.tab) : undefined}>
              <span className="bg-surface pr-1.5"><StageIcon state={st} className="h-4 w-4" /></span>
              <span className={cn('text-[13px] leading-tight', st === 'todo' ? 'text-muted' : 'font-semibold', canOpen(s.tab) && 'hover:underline hover:decoration-accent hover:decoration-2 hover:underline-offset-4')}>
                {i + 1}. {s.label}
              </span>
              <span className={cn('text-xs', st === 'stopped' ? 'text-danger-ink' : 'text-muted')}>
                {inst ? statusLabel(inst.status) : '—'}
                {inst?.completed_at ? ` · ${fmtDate(inst.completed_at)}` : inst?.started_at && isCurrent ? ` · since ${fmtDate(inst.started_at)}` : ''}
              </span>
            </StepWrapper>
          </li>
        );
      })}
    </ol>
  );
}

const STEP_CLASS = 'relative flex w-full flex-col items-start gap-0.5 rounded-md pr-3 text-left';

/** A button when the stage's tab is visible to the user, plain text otherwise. */
function StepWrapper({ open, children }: { open?: () => void; children: React.ReactNode }) {
  if (!open) return <div className={STEP_CLASS}>{children}</div>;
  return <button type="button" onClick={open} className={STEP_CLASS}>{children}</button>;
}
