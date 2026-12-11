import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { rpc } from '@/lib/supabase';
import { fmtDateTime } from '@/lib/dates';
import { errorMessage } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Textarea } from '@/components/ui/form-controls';
import { Badge, Dialog } from '@/components/ui/layout';
import { useProfiles, profileName } from '@/features/users/api';
import { tenderKeys } from '@/features/tenders/api';
import type { Tender, TenderDocument } from '@/types/tender';
import { checklistKeys, useChecklist } from './api';
import { fileSize, uploadedVersions } from './DocumentPreview';

const LOCKED = ['SUBMITTED', 'STOPPED'];
const MAX_REASON = 500;

interface Request {
  documentId: string;
  /** Versions ticked when the dialog opens. Omitted: every version that can be deleted. */
  preselect?: string[];
  /** Opened right after a new version was uploaded: worded as an offer, with "Keep all" as the way out. */
  afterUpload?: boolean;
}

/**
 * Deleting older versions of a document. Deleted versions are hidden from everyone and can't be viewed or downloaded;
 * the files stay in storage and the deletion is in the activity log. The latest version and versions accepted on the
 * checklist can't be deleted (the server enforces this too, along with submitted versions and locked tenders).
 */
export function useDeleteVersions({ tender, docs }: { tender: Tender; docs: TenderDocument[] | undefined }) {
  const { can } = useAuth();
  const checklist = useChecklist(tender.id);
  const [request, setRequest] = React.useState<Request | null>(null);
  const canDelete = can('documents', 'delete') && !LOCKED.includes(tender.overall_status);

  const accepted = React.useMemo(
    () => new Set((checklist.data ?? []).map((i) => i.accepted_version_id).filter((x): x is string => !!x)),
    [checklist.data],
  );
  /** Why a version can't be deleted, or null if it can. */
  const blockReason = React.useCallback(
    (doc: TenderDocument, versionId: string) =>
      versionId === doc.current_version_id ? 'Latest' : accepted.has(versionId) ? 'Accepted on checklist' : null,
    [accepted],
  );
  const deletable = React.useCallback(
    (doc: TenderDocument) => uploadedVersions(doc).filter((v) => !blockReason(doc, v.id)),
    [blockReason],
  );

  /**
   * Ask to delete versions of a document. Callers may hold the document list from before their refresh, so whether
   * there is anything to delete is decided when the dialog renders, from the current list.
   */
  const requestDelete = React.useCallback((r: Request) => {
    if (canDelete) setRequest(r);
  }, [canDelete]);

  const doc = request ? docs?.find((d) => d.id === request.documentId) : undefined;
  // After an upload, offer the dialog only when an older version can actually be deleted.
  const nothingToOffer = !!request?.afterUpload && !!doc && deletable(doc).length === 0;
  // Drop the request rather than keep it waiting: it must not pop up later when, say, a version gets reopened.
  if (nothingToOffer) setRequest(null);
  const dialog = request && doc && !nothingToOffer ? (
    <DeleteVersionsDialog
      key={`${request.documentId}:${request.preselect?.join(',') ?? 'all'}`}
      tender={tender}
      doc={doc}
      request={request}
      blockReason={(id) => blockReason(doc, id)}
      onClose={() => setRequest(null)}
    />
  ) : null;

  return { canDelete, requestDelete, isDeletable: (d: TenderDocument, versionId: string) => canDelete && !blockReason(d, versionId), dialog };
}

export type VersionDeletion = ReturnType<typeof useDeleteVersions>;

function DeleteVersionsDialog({ tender, doc, request, blockReason, onClose }: {
  tender: Tender;
  doc: TenderDocument;
  request: Request;
  blockReason: (versionId: string) => string | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const profiles = useProfiles();
  const versions = uploadedVersions(doc);
  const older = versions.filter((v) => v.id !== doc.current_version_id);
  const latest = versions.find((v) => v.id === doc.current_version_id);
  const [selected, setSelected] = React.useState<Set<string>>(
    () => new Set((request.preselect ?? older.map((v) => v.id)).filter((id) => !blockReason(id))),
  );
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const count = selected.size;

  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  async function confirm() {
    if (count === 0) return;
    setBusy(true);
    try {
      await rpc('delete_document_versions', { p_version_ids: [...selected], p_reason: reason.trim() || null });
      await Promise.all([
        qc.invalidateQueries({ queryKey: tenderKeys.documentsBase(tender.id) }),
        qc.invalidateQueries({ queryKey: checklistKeys.all(tender.id) }),
        qc.invalidateQueries({ queryKey: tenderKeys.lists }),
      ]);
      toast.success(count === 1 ? 'Version deleted' : `${count} versions deleted`);
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={request.afterUpload ? 'Delete older versions?' : 'Delete versions'}
      description={
        request.afterUpload
          ? `A new version of “${doc.title}” is uploaded${latest ? ` (v${latest.version_no})` : ''}. You can delete the older versions you no longer need.`
          : `Choose which versions of “${doc.title}” to delete.`
      }
      wide
      footer={<>
        <Button variant="outline" disabled={busy} onClick={onClose}>{request.afterUpload ? 'Keep all' : 'Cancel'}</Button>
        <Button variant="danger" loading={busy} disabled={count === 0} onClick={confirm}>
          <Trash2 className="h-4 w-4" /> {count === 0 ? 'Delete' : count === 1 ? 'Delete 1 version' : `Delete ${count} versions`}
        </Button>
      </>}
    >
      <div className="space-y-4">
        <ul className="divide-y divide-border rounded-md border border-border">
          {latest && (
            <li className="flex items-center gap-3 px-3 py-2 text-sm">
              <Checkbox checked={false} disabled aria-label={`v${latest.version_no} is the latest version`} />
              <VersionLabel no={latest.version_no} name={latest.original_filename} meta={`${fileSize(latest.size_bytes)} · ${fmtDateTime(latest.uploaded_at)} · ${profileName(profiles.data, latest.uploaded_by)}`} />
              <Badge tone="success">Latest, kept</Badge>
            </li>
          )}
          {older.map((v) => {
            const blocked = blockReason(v.id);
            const id = `del-${v.id}`;
            return (
              <li key={v.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <Checkbox id={id} checked={selected.has(v.id)} disabled={!!blocked || busy} onCheckedChange={(c) => toggle(v.id, c === true)} />
                <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                  <VersionLabel no={v.version_no} name={v.original_filename} meta={`${fileSize(v.size_bytes)} · ${fmtDateTime(v.uploaded_at)} · ${profileName(profiles.data, v.uploaded_by)}`} />
                </label>
                {blocked && <Badge tone="info">{blocked}, kept</Badge>}
              </li>
            );
          })}
        </ul>
        <Field label="Reason (optional)" htmlFor="delete-versions-reason">
          <Textarea id="delete-versions-reason" rows={2} maxLength={MAX_REASON} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Superseded by the signed copy" />
        </Field>
        <p className="text-xs text-muted">
          Deleted versions are hidden from everyone and can't be viewed or downloaded. The deletion is recorded in the activity log, and an admin can restore a version if needed.
        </p>
      </div>
    </Dialog>
  );
}

function VersionLabel({ no, name, meta }: { no: number; name: string; meta: string }) {
  return (
    <span className="block min-w-0 flex-1">
      <span className="block truncate"><span className="font-medium tabular">v{no}</span> · {name}</span>
      <span className="block text-xs text-muted">{meta}</span>
    </span>
  );
}

/** Bin icon for one version row. */
export function DeleteVersionButton({ versionNo, onClick }: { versionNo: number; onClick: () => void }) {
  return (
    <Button size="icon" variant="ghost" className="h-8 w-8 text-danger-ink" aria-label={`Delete version ${versionNo}`} title="Delete this version" onClick={onClick}>
      <Trash2 className="h-4 w-4" />
    </Button>
  );
}
