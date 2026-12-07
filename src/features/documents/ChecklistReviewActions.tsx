import * as React from 'react';
import { toast } from 'sonner';
import { rpc } from '@/lib/supabase';
import { fmtDate } from '@/lib/dates';
import { Checkbox, Field, Select } from '@/components/ui/form-controls';
import { ReasonDialog } from '@/components/common';
import type { ChecklistItem } from './api';

type ReviewDecision = 'ACCEPTED' | 'REJECTED' | 'REVISION_REQUIRED';

/** Accept, reject or send back the document linked to a checklist item. */
export function ChecklistReviewDialog({ item, onClose, onDone }: { item: ChecklistItem; onClose: () => void; onDone: () => unknown }) {
  const [decision, setDecision] = React.useState<ReviewDecision>('ACCEPTED');
  const [sig, setSig] = React.useState(false);
  const [nota, setNota] = React.useState(false);
  return (
    <ReasonDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Review: ${item.title}`}
      description="Check the file against what the tender actually asks for. An upload alone is not compliance."
      required={decision !== 'ACCEPTED'}
      tone={decision === 'ACCEPTED' ? 'default' : 'danger'}
      confirmLabel={decision === 'ACCEPTED' ? 'Accept' : decision === 'REJECTED' ? 'Reject' : 'Ask for changes'}
      onConfirm={async (comments) => {
        await rpc('review_checklist_item', { p_item_id: item.id, p_decision: decision, p_comments: comments || null, p_signature_ok: sig, p_notarization_ok: nota });
        await onDone();
        toast.success(decision === 'ACCEPTED' ? 'Accepted' : 'Sent back');
      }}
    >
      <Field label="Decision" htmlFor="rv-dec">
        <Select
          id="rv-dec"
          value={decision}
          onValueChange={(v) => setDecision(v as ReviewDecision)}
          options={[
            { value: 'ACCEPTED', label: 'Accept' },
            { value: 'REVISION_REQUIRED', label: 'Ask for changes' },
            { value: 'REJECTED', label: 'Reject' },
          ]}
        />
      </Field>
      {item.signature_required && <label className="flex items-center gap-2 text-sm"><Checkbox checked={sig} onCheckedChange={(c) => setSig(c === true)} />The required signature is present</label>}
      {item.notarization_required && <label className="flex items-center gap-2 text-sm"><Checkbox checked={nota} onCheckedChange={(c) => setNota(c === true)} />The required stamp or notarisation is present</label>}
      {item.expiry_date && <p className="text-sm">Expiry: {fmtDate(item.expiry_date)}</p>}
    </ReasonDialog>
  );
}

/** Mark an item not applicable, with the reason kept in the audit log. */
export function NotApplicableDialog({ item, onClose, onDone }: { item: ChecklistItem | null; onClose: () => void; onDone: () => unknown }) {
  return (
    <ReasonDialog
      open={!!item}
      onOpenChange={(o) => !o && onClose()}
      title={`Not applicable: ${item?.title}`}
      description="Only when this tender does not require the item. The reason is kept in the audit log."
      onConfirm={async (reason) => {
        await rpc('mark_checklist_not_applicable', { p_item_id: item!.id, p_reason: reason });
        await onDone();
        toast.success('Marked not applicable');
      }}
    />
  );
}

/** Return an accepted or not-applicable item for upload or review. */
export function ReopenDialog({ item, onClose, onDone }: { item: ChecklistItem | null; onClose: () => void; onDone: () => unknown }) {
  return (
    <ReasonDialog
      open={!!item}
      onOpenChange={(o) => !o && onClose()}
      title={`Reopen: ${item?.title}`}
      description="Returns the item for upload or review."
      onConfirm={async (reason) => {
        await rpc('reopen_checklist_item', { p_item_id: item!.id, p_reason: reason });
        await onDone();
        toast.success('Item reopened');
      }}
    />
  );
}
