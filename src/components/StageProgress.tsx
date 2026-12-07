import * as React from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronDown, Circle, OctagonX } from 'lucide-react';
import { fmtDate, fmtDateTime } from '@/lib/dates';
import { statusLabel } from '@/lib/status';
import { cn } from '@/lib/utils';
import { Popover } from '@/components/ui/popover';
import { StatusBadge } from '@/components/StatusBadge';
import { PHASES, STAGES, type OverallStatus, type StageKey, type StageStatus } from '@/types/tender';
import { useStages } from '@/features/tenders/api';

type SegState = 'done' | 'current' | 'attention' | 'stopped' | 'todo';

export interface ProgressInput {
  id: string;
  overall_status: OverallStatus;
  current_stage: StageKey;
  current_stage_status: StageStatus | null;
  stopped_reason?: string | null;
  last_status_change_at?: string;
}

/** State of each stage, derived from the current stage only (no extra query). */
export function segmentStates(p: Pick<ProgressInput, 'overall_status' | 'current_stage' | 'current_stage_status'>): SegState[] {
  const idx = Math.max(0, STAGES.findIndex((s) => s.key === p.current_stage));
  return STAGES.map((_, i) => {
    if (p.overall_status === 'SUBMITTED') return 'done';
    if (i < idx) return 'done';
    if (i > idx) return 'todo';
    if (p.overall_status === 'STOPPED') return 'stopped';
    if (p.current_stage_status === 'WAITING_FOR_INFORMATION' || p.current_stage_status === 'REVISION_REQUIRED') return 'attention';
    return 'current';
  });
}

const SEG_CLASS: Record<SegState, string> = {
  done: 'bg-accent',
  current: 'bg-ink',
  attention: 'bg-warning',
  stopped: 'bg-danger',
  todo: 'bg-border',
};

/** One segment per stage, in three phase groups (start, middle, final). */
function ProgressBar({ states, className }: { states: SegState[]; className?: string }) {
  return (
    <div className={cn('flex items-center gap-1.5', className)} aria-hidden>
      {PHASES.map((phase) => (
        <div key={phase} className="flex flex-1 gap-0.5">
          {STAGES.map((s, i) => (s.phase === phase ? <span key={s.key} className={cn('h-1.5 flex-1 rounded-full', SEG_CLASS[states[i]])} /> : null))}
        </div>
      ))}
    </div>
  );
}

function phaseOf(stage: StageKey) {
  return STAGES.find((s) => s.key === stage)?.phase ?? 'Start';
}

/**
 * Current stage as a coloured pill so it reads at a glance: light teal in progress, amber waiting, red stopped,
 * solid teal with a tick once submitted. Text stays ink (or danger ink on red) for contrast.
 */
const PILL_CLASS: Record<SegState | 'submitted', string> = {
  current: 'bg-accent-soft text-ink',
  attention: 'bg-warning-soft text-ink',
  stopped: 'bg-danger-soft text-danger-ink',
  submitted: 'bg-accent text-ink',
  done: 'bg-accent text-ink',
  todo: 'bg-sunken text-muted',
};

function StagePill({ state, label, sub, submitted }: { state: SegState; label: string; sub: string | null; submitted: boolean }) {
  const key = submitted ? 'submitted' : state;
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1.5 rounded-sm px-2 py-0.5 text-[13px] font-semibold', PILL_CLASS[key])}>
      {submitted ? <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={3} aria-hidden />
        : state === 'stopped' ? <OctagonX className="h-3.5 w-3.5 shrink-0" aria-hidden />
        : <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', state === 'attention' ? 'bg-warning' : 'bg-accent-strong')} aria-hidden />}
      <span className="truncate">{label}</span>
      {sub && !submitted && <span className="truncate text-xs font-medium opacity-80">· {sub}</span>}
    </span>
  );
}

/** List cell: where the tender is now (phase, stage, step) and a click-through to every stage. */
export function StageProgress({ row }: { row: ProgressInput }) {
  const [open, setOpen] = React.useState(false);
  const states = segmentStates(row);
  const step = STAGES.findIndex((s) => s.key === row.current_stage) + 1;
  const stage = STAGES.find((s) => s.key === row.current_stage);
  const subStatus =
    row.overall_status === 'STOPPED' ? 'Stopped'
    : row.overall_status === 'SUBMITTED' ? 'Complete'
    : row.current_stage_status && row.current_stage_status !== 'IN_PROGRESS' ? statusLabel(row.current_stage_status)
    : null;

  return (
    // Stops the table row's click (which opens the tender) when using the progress control.
    <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Popover
        open={open}
        onOpenChange={setOpen}
        align="start"
        className="w-[22rem]"
        trigger={
          <button
            type="button"
            className="group block w-44 rounded-md p-1.5 -m-1.5 text-left hover:bg-sunken"
            aria-label={`Progress: ${stage?.label}, step ${step} of ${STAGES.length}. Show all stages`}
          >
            <span className="flex items-center justify-between gap-2 text-[11px] font-medium tracking-wide text-muted uppercase">
              {row.overall_status === 'SUBMITTED' ? 'Final · done' : `${phaseOf(row.current_stage)} · ${step}/${STAGES.length}`}
              <ChevronDown className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
            </span>
            <ProgressBar states={states} className="my-1.5" />
            <StagePill state={states[step - 1] ?? 'current'} label={stage?.short ?? '—'} sub={subStatus} submitted={row.overall_status === 'SUBMITTED'} />
          </button>
        }
      >
        {open && <StagePanel row={row} />}
      </Popover>
    </div>
  );
}

function StagePanel({ row }: { row: ProgressInput }) {
  const stages = useStages(row.id);
  const states = segmentStates(row);
  return (
    <div className="p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">All stages</p>
        <StatusBadge status={row.overall_status} />
      </div>
      <ol className="space-y-3">
        {PHASES.map((phase) => (
          <li key={phase}>
            <p className="mb-1 text-[11px] font-semibold tracking-wide text-faint uppercase">{phase}</p>
            <ol className="space-y-1">
              {STAGES.map((s, i) => {
                if (s.phase !== phase) return null;
                const inst = stages.data?.find((x) => x.stage_key === s.key);
                const st = states[i];
                return (
                  <li key={s.key} className={cn('flex items-start gap-2.5 rounded-md px-2 py-1.5', st !== 'done' && st !== 'todo' && 'bg-sunken')}>
                    <StageIcon state={st} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className={cn('text-[13px]', st === 'todo' ? 'text-muted' : 'font-medium')}>{s.label}</span>
                        <span className="text-[11px] text-muted">{inst ? statusLabel(inst.status) : stages.isLoading ? '…' : ''}</span>
                      </div>
                      {inst && (inst.started_at || inst.completed_at) && (
                        <p className="text-[11px] text-muted">
                          {inst.completed_at ? `Done ${fmtDate(inst.completed_at)}` : `Started ${fmtDate(inst.started_at)}`}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
      </ol>
      {row.overall_status === 'STOPPED' && row.stopped_reason && (
        <p className="mt-3 rounded-md bg-danger-soft px-3 py-2 text-xs text-danger-ink">Stopped: {row.stopped_reason}</p>
      )}
      <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
        <span className="text-[11px] text-muted">{row.last_status_change_at ? `Last change ${fmtDateTime(row.last_status_change_at)}` : ''}</span>
        <Link to={`/tenders/${row.id}`} className="text-[13px] font-medium underline decoration-accent decoration-2 underline-offset-4">Open tender</Link>
      </div>
    </div>
  );
}

export function StageIcon({ state, className }: { state: SegState; className?: string }) {
  const base = cn('mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full', className);
  if (state === 'done') return <span className={cn(base, 'bg-accent text-ink')}><Check className="h-3 w-3" strokeWidth={3} /></span>;
  if (state === 'stopped') return <OctagonX className={cn('mt-0.5 h-4 w-4 shrink-0 text-danger', className)} />;
  if (state === 'current') return <span className={cn(base, 'border-[5px] border-ink bg-surface')} />;
  if (state === 'attention') return <span className={cn(base, 'border-[5px] border-warning bg-surface')} />;
  return <Circle className={cn('mt-0.5 h-4 w-4 shrink-0 text-border-strong', className)} />;
}
