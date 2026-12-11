import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Check, HelpCircle, Loader2, Pencil, Trash2, X } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { rpc } from '@/lib/supabase';
import { fmtDateTime } from '@/lib/dates';
import { canEditStage } from '@/lib/workflow';
import { useAction } from '@/lib/useAction';
import { cn, errorMessage } from '@/lib/utils';
import { MAX_LEN, zName, zText } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Field, FormSelect, Input, Textarea } from '@/components/ui/form-controls';
import { Card, CardBody, CardHeader, Dialog } from '@/components/ui/layout';
import { GridTd, GridTh } from '@/components/ui/grid';
import { Checkbox } from '@/components/ui/form-controls';
import { SelectAllCheckbox, SelectionBar, useRowSelection, type RowSelection } from '@/components/BulkSelect';
import { useConfirm } from '@/components/ui/confirm';
import { EmptyState, QueryView, ReasonDialog } from '@/components/common';
import { FeasibilityStatusTag } from './FeasibilityStatusTag';
import { useProfiles, profileName } from '@/features/users/api';
import { useInvalidateTender } from '@/features/tenders/api';
import type { TabProps } from '@/features/tenders/types';
import {
  deleteCriteria, deleteCriterion, feasibilityKeys, saveCriterion, updateCriterion, useFeasibilityCriteria, useFeasibilityDecisions,
  type CriterionKind, type CriterionStatus, type FeasibilityCriterion, type FeasibilityDecision,
} from './api';

const CRITERION_STATUS: { value: CriterionStatus; label: string }[] = [
  { value: 'FEASIBLE', label: 'Feasible for us' },
  { value: 'MAYBE', label: 'Maybe' },
  { value: 'NOT_FEASIBLE', label: 'Not feasible for us' },
];

export function FeasibilityTab({ tender: t }: TabProps) {
  const { can } = useAuth();
  return (
    <div className="space-y-5">
      <DecisionCard tender={t} canDecide={can('feasibility', 'update')} />
      <CriteriaCard tenderId={t.id} kind="ELIGIBILITY" editable={canEditStage(t, 'criteria')} />
      <CriteriaCard tenderId={t.id} kind="SCORE" editable={canEditStage(t, 'criteria')} />
    </div>
  );
}

const KIND_COPY: Record<CriterionKind, { title: string; empty: string; hint: string; noun: string }> = {
  ELIGIBILITY: {
    title: 'Tender criteria',
    empty: 'No criteria recorded',
    hint: 'What the tender asks for (eligibility, experience, turnover, technology…) and whether we can meet it.',
    noun: 'criterion',
  },
  SCORE: {
    title: 'Score criteria',
    empty: 'No score criteria recorded',
    hint: 'How bids are scored (marks per item, pass mark, technical/financial weightage) and whether we can score well on it.',
    noun: 'score criterion',
  },
};

/**
 * Feasible yes / maybe / no. Yes and maybe move the tender on; no stops it.
 * A "maybe" can be settled later (yes, maybe again, or no) while the tender is still in estimation or documents.
 */
function DecisionCard({ tender: t, canDecide }: TabProps & { canDecide: boolean }) {
  const profiles = useProfiles();
  const invalidate = useInvalidateTender();
  const decisions = useFeasibilityDecisions(t.id);
  const [picked, setChoice] = React.useState<FeasibilityDecision | null>(null);
  const [confirming, setConfirming] = React.useState(false);
  const latest = decisions.data?.[0];
  // A stored Maybe stays selected, so the card shows the current answer.
  const storedMaybe = latest?.result === 'MAYBE';
  const settlingMaybe = storedMaybe && (t.overall_status === 'ESTIMATION_IN_PROGRESS' || t.overall_status === 'DOCUMENT_PREPARATION');
  const editable = canDecide && (canEditStage(t, 'feasibility') || settlingMaybe);
  const choice = picked ?? (storedMaybe ? 'MAYBE' : null);
  const updatingMaybe = settlingMaybe && choice === 'MAYBE';

  const option = (value: FeasibilityDecision, label: string, Icon: typeof Check) => {
    const selected = choice === value;
    const picked = { FEASIBLE: 'border-go bg-go-soft', MAYBE: 'border-warning bg-warning-soft', NOT_FEASIBLE: 'border-danger bg-danger-soft' }[value];
    return (
      <label
        className={cn(
          'flex cursor-pointer items-center gap-2.5 rounded-md border px-4 py-3 text-sm font-medium transition-colors',
          selected ? picked : 'border-border hover:bg-sunken',
        )}
      >
        <input type="radio" name="feasible" className="sr-only" checked={selected} onChange={() => setChoice(value)} />
        <span className={cn('grid h-5 w-5 place-items-center rounded border', selected ? 'border-ink bg-ink text-white' : 'border-border-strong')} aria-hidden>
          {selected && <Icon className="h-3.5 w-3.5" strokeWidth={3} />}
        </span>
        {label}
      </label>
    );
  };

  return (
    <Card>
      <CardHeader
        title="Is this tender feasible for us?"
        description={editable
          ? settlingMaybe
            ? 'This tender moved on as maybe. Change the answer to yes or no once you know; no stops the tender.'
            : 'Yes or maybe moves the tender to estimation (or straight to documents if the quotation is already final). A maybe can be changed to yes or no later. No stops the tender.'
          : undefined}
      />
      <CardBody className="space-y-4">
        {latest ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <FeasibilityStatusTag status={latest.result} />
            <span className="text-muted">
              {profileName(profiles.data, latest.decided_by)} · {fmtDateTime(latest.decided_at)}
              {latest.recommendation ? ` · “${latest.recommendation}”` : ''}
            </span>
          </div>
        ) : !editable ? (
          <p className="text-sm text-muted">No decision recorded.</p>
        ) : null}

        {editable && (
          <>
            <fieldset className="grid gap-2 sm:max-w-2xl sm:grid-cols-3">
              <legend className="sr-only">Feasible for us</legend>
              {option('FEASIBLE', 'Yes, feasible', Check)}
              {option('MAYBE', 'Maybe', HelpCircle)}
              {option('NOT_FEASIBLE', 'No, not feasible', X)}
            </fieldset>
            <div className="flex flex-wrap items-center gap-3">
              <Button disabled={!choice} variant={choice === 'NOT_FEASIBLE' ? 'danger' : 'default'} onClick={() => setConfirming(true)}>
                {updatingMaybe ? 'Update maybe' : 'Save decision'}
              </Button>
              {updatingMaybe && <span className="text-[13px] text-muted">Saved as maybe. Save again to record a new reason, or choose yes or no.</span>}
              {storedMaybe && !settlingMaybe && choice === 'MAYBE' && <span className="text-[13px] text-muted">Save to move the tender on.</span>}
              {!choice && <span className="text-[13px] text-muted">Choose an answer above to save it.</span>}
            </div>
          </>
        )}
      </CardBody>

      <ReasonDialog
        open={confirming && !!choice}
        onOpenChange={(o) => !o && setConfirming(false)}
        title={choice === 'NOT_FEASIBLE' ? 'Not feasible: stop this tender' : choice === 'MAYBE' ? (settlingMaybe ? 'Update maybe' : 'Maybe: continue for now') : 'Feasible: continue with this tender'}
        description={choice === 'NOT_FEASIBLE'
          ? 'The tender is stopped and can no longer be changed. This cannot be undone.'
          : choice === 'MAYBE'
            ? settlingMaybe
              ? 'Records maybe again with a new reason. Earlier answers stay in the history.'
              : 'Feasibility is marked done as maybe and the tender moves on. You can change it to yes or no later.'
            : settlingMaybe
              ? 'Records the tender as feasible. Earlier answers stay in the history.'
              : 'Feasibility is marked done and the tender moves on.'}
        tone={choice === 'NOT_FEASIBLE' ? 'danger' : 'default'}
        confirmLabel={choice === 'NOT_FEASIBLE' ? 'Stop tender' : choice === 'MAYBE' ? (settlingMaybe ? 'Update maybe' : 'Save as maybe') : 'Confirm'}
        required={false}
        onConfirm={async (reason) => {
          await rpc('record_feasibility_decision', { p_tender_id: t.id, p_decision: choice, p_reason: reason || null, p_notes: null });
          await invalidate(t.id);
          setChoice(null);
          toast.success(choice === 'NOT_FEASIBLE' ? 'Tender stopped: not feasible' : choice === 'MAYBE' ? (settlingMaybe ? 'Maybe updated' : 'Saved as maybe: tender moved on') : 'Marked feasible');
        }}
      />
    </Card>
  );
}

function CriteriaCard({ tenderId, kind, editable }: { tenderId: string; kind: CriterionKind; editable: boolean }) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const refreshCriteria = () => qc.invalidateQueries({ queryKey: feasibilityKeys.criteria(tenderId) });
  const copy = KIND_COPY[kind];
  // One query for both lists; each card shows its own kind. Rows saved before the kind column existed count as ELIGIBILITY.
  const criteria = useFeasibilityCriteria(tenderId);
  const ofKind = React.useCallback((list: FeasibilityCriterion[]) => list.filter((c) => (c.kind ?? 'ELIGIBILITY') === kind), [kind]);
  const kindRows = React.useMemo(() => (criteria.data ? ofKind(criteria.data) : undefined), [criteria.data, ofKind]);
  const filtered = { ...criteria, data: kindRows } as typeof criteria;
  const [editing, setEditing] = React.useState<Partial<FeasibilityCriterion> | null>(null);
  const rows = React.useMemo(() => kindRows ?? [], [kindRows]);
  const count = (st: CriterionStatus) => rows.filter((r) => r.status === st).length;
  const remove = useAction((id: string) => deleteCriterion(id), { success: 'Criterion deleted', onSuccess: refreshCriteria });
  const canDelete = editable && can('feasibility', 'delete');
  const ids = React.useMemo(() => (canDelete ? rows.map((r) => r.id) : []), [canDelete, rows]);
  const selection = useRowSelection(ids);
  const removeMany = useAction(async (list: string[]) => {
    const deleted = await deleteCriteria(list);
    if (deleted < list.length) toast.warning(`${list.length - deleted} could not be deleted (no permission or already removed)`);
    return deleted;
  }, {
    onSuccess: async (deleted) => {
      selection.clear();
      if (deleted) toast.success(deleted === 1 ? '1 criterion deleted' : `${deleted} criteria deleted`);
      await refreshCriteria();
    },
  });

  async function askRemoveMany() {
    const list = selection.selected;
    const titles = rows.filter((r) => list.includes(r.id)).map((r) => r.title);
    const ok = await confirm({
      title: list.length === 1 ? 'Delete 1 criterion?' : `Delete ${list.length} criteria?`,
      description: (
        <>
          <p>These will be removed from {copy.title.toLowerCase()}:</p>
          <ul className="mt-2 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5 text-muted">
            {titles.map((title, n) => <li key={n}>{title}</li>)}
          </ul>
        </>
      ),
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (ok) removeMany.mutate(list);
  }

  async function askRemove(c: FeasibilityCriterion) {
    if (!(await confirm({ title: 'Delete criterion?', description: `“${c.title}” will be removed.`, confirmLabel: 'Delete', tone: 'danger' }))) return;
    remove.mutate(c.id);
  }

  return (
    <Card>
      <CardHeader
        title={copy.title}
        description={rows.length
          ? (
            <span className="mt-1 flex flex-wrap gap-1.5">
              <CountChip tone="go" n={count('FEASIBLE')} label="feasible" />
              <CountChip tone="maybe" n={count('MAYBE')} label="maybe" />
              <CountChip tone="no" n={count('NOT_FEASIBLE')} label="not feasible for us" />
            </span>
          )
          : copy.hint}
        actions={editable && can('feasibility', 'create') && (
          <Button size="sm" onClick={() => setEditing({ status: 'NOT_FEASIBLE' })}>Add {copy.noun}</Button>
        )}
      />
      <SelectionBar count={selection.count} noun={['criterion', 'criteria']} busy={removeMany.isPending} onClear={selection.clear} onDelete={askRemoveMany} />
      <QueryView query={filtered} empty={<EmptyState title={copy.empty} />}>
        {(list) => (
          <CriteriaGrid
            rows={list}
            selection={canDelete ? selection : undefined}
            editable={editable && can('feasibility', 'update')}
            canDelete={canDelete}
            onSaved={refreshCriteria}
            onEdit={setEditing}
            onDelete={askRemove}
            deleting={remove.isPending || removeMany.isPending}
          />
        )}
      </QueryView>
      {editing && (
        <CriterionDialog
          tenderId={tenderId}
          kind={kind}
          value={editing}
          editable={editable && can('feasibility', editing.id ? 'update' : 'create')}
          sortOrder={rows.length}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

const CHIP = {
  go: 'border-go/40 bg-go-soft',
  maybe: 'border-warning/50 bg-warning-soft',
  no: 'border-danger/40 bg-danger-soft',
} as const;
const CHIP_MARK = { go: 'bg-go', maybe: 'bg-warning', no: 'bg-danger' } as const;

/** Count per answer in the card header, coloured like the status tags. */
function CountChip({ tone, n, label }: { tone: keyof typeof CHIP; n: number; label: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs text-ink', CHIP[tone], n === 0 && 'opacity-60')}>
      <span className={cn('h-2 w-2 rounded-[2px]', CHIP_MARK[tone])} aria-hidden />
      <span className="font-semibold tabular">{n}</span> {label}
    </span>
  );
}

/** Fields that can be edited in the grid. */
type CriterionField = 'title' | 'description' | 'status' | 'notes';

const FIELD_LABEL: Record<CriterionField, string> = { title: 'criterion', description: 'description', status: 'feasibility', notes: 'notes' };

const criterionRaw = (c: FeasibilityCriterion, field: CriterionField) =>
  field === 'description' ? c.description ?? '' : field === 'notes' ? c.notes ?? '' : c[field];

/** Same rules as the criterion dialog. Returns the value to save, or an error message. */
function parseCriterion(field: CriterionField, raw: string): { value: string | null } | { error: string } {
  const v = raw.trim();
  switch (field) {
    case 'title':
      if (!v) return { error: 'Criterion is required' };
      return v.length > MAX_LEN.title ? { error: `Criterion: up to ${MAX_LEN.title} characters` } : { value: v };
    case 'description':
      return v.length > MAX_LEN.text ? { error: `Description: up to ${MAX_LEN.text} characters` } : { value: v || null };
    case 'notes':
      return v.length > MAX_LEN.text ? { error: `Notes: up to ${MAX_LEN.text} characters` } : { value: v || null };
    case 'status':
      return CRITERION_STATUS.some((s) => s.value === v) ? { value: v } : { error: 'Choose feasible, maybe or not feasible' };
  }
}

/**
 * Criteria as a grid. Click a value to edit it in place: Enter or leaving the cell saves, Escape cancels.
 * In the description and notes, Shift+Enter adds a new line. One field is saved at a time.
 */
function CriteriaGrid({ rows, selection, editable, canDelete, onSaved, onEdit, onDelete, deleting }: {
  rows: FeasibilityCriterion[];
  /** Present when rows can be selected for bulk delete. */
  selection?: RowSelection;
  editable: boolean;
  canDelete: boolean;
  onSaved: () => unknown;
  onEdit: (c: FeasibilityCriterion) => void;
  onDelete: (c: FeasibilityCriterion) => void;
  deleting: boolean;
}) {
  const [active, setActive] = React.useState<{ id: string; field: CriterionField } | null>(null);
  const [saving, setSaving] = React.useState<{ id: string; field: CriterionField } | null>(null);
  const showActions = editable || canDelete;

  async function commit(c: FeasibilityCriterion, field: CriterionField, raw: string) {
    setActive(null);
    if (raw.trim() === criterionRaw(c, field)) return;
    const parsed = parseCriterion(field, raw);
    if ('error' in parsed) {
      toast.error(parsed.error);
      return;
    }
    setSaving({ id: c.id, field });
    try {
      await updateCriterion(c.id, { [field]: parsed.value });
      await onSaved();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(null);
    }
  }

  const cell = (c: FeasibilityCriterion, field: CriterionField, display: React.ReactNode) => {
    const isActive = active?.id === c.id && active.field === field;
    const isSaving = saving?.id === c.id && saving.field === field;
    if (!editable) return <GridTd align="left">{display}</GridTd>;
    return (
      <GridTd align="left" editable active={isActive}>
        {isActive ? (
          <CriterionCellEditor criterion={c} field={field} onCommit={(v) => commit(c, field, v)} onCancel={() => setActive(null)} />
        ) : (
          <button
            type="button"
            disabled={!!saving}
            onClick={() => setActive({ id: c.id, field })}
            className="flex w-full items-start gap-1.5 px-3 py-2.5 text-left hover:bg-accent-soft focus-visible:bg-accent-soft focus-visible:outline-none"
            aria-label={`Edit ${FIELD_LABEL[field]} of ${c.title}`}
          >
            {isSaving && <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-muted" aria-hidden />}
            <span className={cn('min-w-0', isSaving && 'opacity-50')}>{display}</span>
          </button>
        )}
      </GridTd>
    );
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[960px] border-collapse text-sm">
        <thead>
          <tr>
            {selection && (
              <GridTh className="w-10">
                <span className="flex justify-center"><SelectAllCheckbox selection={selection} ids={rows.map((r) => r.id)} label="Select all criteria" /></span>
              </GridTh>
            )}
            <GridTh className="w-12">#</GridTh>
            <GridTh align="left" className="w-[18%] min-w-48">Criterion</GridTh>
            <GridTh align="left">Description</GridTh>
            <GridTh align="left" className="w-40">Feasible for us</GridTh>
            <GridTh align="left" className="w-[18%] min-w-44">Notes / comments</GridTh>
            {showActions && <GridTh className="w-20"><span className="sr-only">Actions</span></GridTh>}
          </tr>
        </thead>
        <tbody>
          {rows.map((c, idx) => (
            <tr key={c.id} className={selection?.isSelected(c.id) ? 'bg-accent-soft/60' : undefined}>
              {selection && (
                <GridTd>
                  <span className="flex justify-center">
                    <Checkbox checked={selection.isSelected(c.id)} onCheckedChange={(v) => selection.toggle(c.id, v === true)} aria-label={`Select ${c.title}`} />
                  </span>
                </GridTd>
              )}
              <GridTd computed><span className="tabular">{idx + 1}</span></GridTd>
              {cell(c, 'title', <span className="font-medium">{c.title}</span>)}
              {cell(c, 'description', c.description
                ? <span className="text-[13px] whitespace-pre-wrap text-muted">{c.description}</span>
                : <span className="text-muted">—</span>)}
              {cell(c, 'status', <FeasibilityStatusTag status={c.status} />)}
              {cell(c, 'notes', c.notes
                ? <span className="text-[13px] whitespace-pre-wrap">{c.notes}</span>
                : <span className="text-muted">—</span>)}
              {showActions && (
                <GridTd align="right">
                  <div className="flex justify-end gap-0.5 px-1.5">
                    {editable && (
                      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Edit all fields of ${c.title}`} title="Edit in a dialog" onClick={() => onEdit(c)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                    {canDelete && (
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-danger-ink hover:bg-danger-soft" aria-label={`Delete ${c.title}`} title="Delete" disabled={deleting} onClick={() => onDelete(c)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </GridTd>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {editable && <p className="border-t border-border px-4 py-2 text-xs text-muted">Click a value to change it. Enter saves, Shift+Enter adds a line in the description or notes, Esc cancels.</p>}
    </div>
  );
}

function CriterionCellEditor({ criterion, field, onCommit, onCancel }: {
  criterion: FeasibilityCriterion;
  field: CriterionField;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = React.useState(() => criterionRaw(criterion, field));
  const done = React.useRef(false);
  const finish = (fn: () => void) => {
    if (done.current) return;
    done.current = true;
    fn();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(() => onCommit(value)); }
    if (e.key === 'Escape') { e.preventDefault(); finish(onCancel); }
  };

  if (field === 'status') {
    return (
      <select
        autoFocus
        aria-label="Feasible for us"
        className="h-10 w-full bg-surface px-3 text-sm focus:outline-none"
        value={value}
        onChange={(e) => finish(() => onCommit(e.target.value))}
        onBlur={() => finish(onCancel)}
        onKeyDown={(e) => e.key === 'Escape' && finish(onCancel)}
      >
        {CRITERION_STATUS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    );
  }
  if (field === 'description' || field === 'notes') {
    return (
      <textarea
        autoFocus
        aria-label={field === 'notes' ? 'Notes' : 'Description'}
        className="block w-full resize-y bg-surface px-3 py-2.5 text-[13px] focus:outline-none"
        rows={Math.min(8, Math.max(3, value.split('\n').length))}
        maxLength={MAX_LEN.text}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => finish(() => onCommit(value))}
        onKeyDown={onKeyDown}
      />
    );
  }
  return (
    <input
      autoFocus
      aria-label="Criterion"
      className="h-10 w-full bg-surface px-3 text-sm font-medium focus:outline-none"
      value={value}
      maxLength={MAX_LEN.title}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(() => onCommit(value))}
      onKeyDown={onKeyDown}
    />
  );
}

const criterionSchema = z.object({
  title: zName(MAX_LEN.title),
  description: zText(),
  status: z.enum(['FEASIBLE', 'NOT_FEASIBLE', 'MAYBE']),
  notes: zText(),
});
type CriterionValues = z.infer<typeof criterionSchema>;

function CriterionDialog({ tenderId, kind, value: v, editable, sortOrder, onClose }: {
  tenderId: string;
  kind: CriterionKind;
  value: Partial<FeasibilityCriterion>;
  editable: boolean;
  sortOrder: number;
  onClose: () => void;
}) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const form = useForm<CriterionValues>({
    resolver: zodResolver(criterionSchema),
    defaultValues: { title: v.title ?? '', description: v.description ?? '', status: v.status ?? 'NOT_FEASIBLE', notes: v.notes ?? '' },
  });
  const { errors } = form.formState;
  const done = async () => {
    await qc.invalidateQueries({ queryKey: feasibilityKeys.criteria(tenderId) });
    onClose();
  };

  const save = useAction(
    (f: CriterionValues) => saveCriterion(tenderId, v.id, { title: f.title, description: f.description || null, status: f.status, notes: f.notes || null }, sortOrder, kind),
    { success: 'Criterion saved', onSuccess: done },
  );
  const remove = useAction((id: string) => deleteCriterion(id), { success: 'Criterion deleted', onSuccess: done });

  async function askRemove() {
    if (!v.id || !(await confirm({ title: 'Delete criterion?', description: `“${v.title}” will be removed.`, confirmLabel: 'Delete', tone: 'danger' }))) return;
    remove.mutate(v.id);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`${v.id ? (editable ? 'Edit' : 'View') : 'Add'} ${KIND_COPY[kind].noun}`}
      footer={<>
        {v.id && editable && can('feasibility', 'delete') && (
          <Button variant="ghost" className="mr-auto text-danger-ink hover:bg-danger-soft" loading={remove.isPending} onClick={askRemove}>Delete</Button>
        )}
        <Button variant="outline" onClick={onClose}>{editable ? 'Cancel' : 'Close'}</Button>
        {editable && <Button loading={save.isPending} onClick={form.handleSubmit((f) => save.mutate(f))}>Save</Button>}
      </>}>
      <div className="space-y-4">
        <Field label="Title" required htmlFor="cr-title" error={errors.title?.message}>
          <Input id="cr-title" placeholder="e.g. Three similar projects in the last five years" maxLength={MAX_LEN.title} disabled={!editable} aria-invalid={!!errors.title} {...form.register('title')} />
        </Field>
        <Field label="Description" htmlFor="cr-desc" error={errors.description?.message}>
          <Textarea id="cr-desc" maxLength={MAX_LEN.text} disabled={!editable} aria-invalid={!!errors.description} {...form.register('description')} />
        </Field>
        <Field label="Status" htmlFor="cr-status">
          <FormSelect id="cr-status" disabled={!editable} control={form.control} name="status" options={CRITERION_STATUS} />
        </Field>
        <Field label="Notes / comments" htmlFor="cr-notes" error={errors.notes?.message}>
          <Textarea id="cr-notes" maxLength={MAX_LEN.text} disabled={!editable} placeholder="e.g. Need a CA certificate for FY 2025–26; check with finance" aria-invalid={!!errors.notes} {...form.register('notes')} />
        </Field>
      </div>
    </Dialog>
  );
}
