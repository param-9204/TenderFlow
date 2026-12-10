import type { OverallStatus } from '@/types/tender';

/** The flow in order, without the end states. */
const ACTIVE_STATUSES: OverallStatus[] = ['DRAFT', 'FEASIBILITY_REVIEW', 'ESTIMATION_IN_PROGRESS', 'DOCUMENT_PREPARATION'];

/** Submitted or stopped: no further workflow actions. */
export const isFinal = (s: OverallStatus) => s === 'SUBMITTED' || s === 'STOPPED';

/** True when the tender has not yet reached `target` in the flow (false once submitted or stopped). */
export function isBefore(s: OverallStatus, target: OverallStatus): boolean {
  const i = ACTIVE_STATUSES.indexOf(s);
  const j = ACTIVE_STATUSES.indexOf(target);
  return i >= 0 && j >= 0 && i < j;
}

export type EditableStage = 'feasibility' | 'criteria' | 'estimation' | 'checklist' | 'documents';

/** Tender statuses in which each stage's data can still change. The database enforces the same rules. */
const EDIT_WINDOW: Record<EditableStage, readonly OverallStatus[]> = {
  // The decision is made once, from draft or feasibility.
  feasibility: ['DRAFT', 'FEASIBILITY_REVIEW'],
  criteria: ACTIVE_STATUSES,
  // The quotation can be built before feasibility is decided.
  estimation: ACTIVE_STATUSES,
  // The checklist can be built from the start; submitting still needs document preparation.
  checklist: ACTIVE_STATUSES,
  documents: ACTIVE_STATUSES,
};

/** Whether the stage is open for changes at the tender's current status. Permission checks are separate. */
export function canEditStage(tender: { overall_status: OverallStatus }, stage: EditableStage): boolean {
  return EDIT_WINDOW[stage].includes(tender.overall_status);
}
