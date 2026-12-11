import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronDown, ChevronRight, Download, Eye, Link2, Plus, Search, Send, Unlink, X } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { rpc } from '@/lib/supabase';
import { downloadFile } from '@/lib/fileService';
import { fmtDate, fmtDateTime } from '@/lib/dates';
import { errorMessage } from '@/lib/utils';
import { canEditStage, isBefore } from '@/lib/workflow';
import { useAction } from '@/lib/useAction';
import { statusLabel } from '@/lib/status';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { Checkbox } from '@/components/ui/form-controls';
import { useConfirm } from '@/components/ui/confirm';
import { SelectAllCheckbox, SelectionBar, useRowSelection, type RowSelection } from '@/components/BulkSelect';
import { Badge, Card, CardHeader, Dialog, Table, Td, Th } from '@/components/ui/layout';
import { EmptyState, ErrorState, LoadingState, ReasonDialog } from '@/components/common';
import { Pagination, useClientPagination } from '@/components/Pagination';
import { ListButton } from '@/components/ui/popover';
import { StatusBadge } from '@/components/StatusBadge';
import type { Tender, TenderDocument } from '@/types/tender';
import { useProfiles, profileName } from '@/features/users/api';
import { tenderKeys, useInvalidateTender, useTenderDocuments } from '@/features/tenders/api';
import type { TabProps } from '@/features/tenders/types';
import { UploadButton } from './UploadButton';
import { ChecklistItemDialog } from './ChecklistItemDialog';
import { DeleteVersionButton, useDeleteVersions, type VersionDeletion } from './DeleteVersions';
import { ChecklistReviewDialog, NotApplicableDialog, ReopenDialog } from './ChecklistReviewActions';
import { DocumentPreviewDialog, fileSize, openDocument, uploadedVersions } from './DocumentPreview';
import { CHECKLIST_DONE, DOC_CATEGORIES, checklistKeys, deleteChecklistItems, docCategoryLabel, useChecklist, type ChecklistItem } from './api';

const today = () => new Date().toISOString().slice(0, 10);
const REVIEWABLE = ['UPLOADED', 'UNDER_REVIEW', 'REVISION_REQUIRED', 'REJECTED', 'EXPIRED'];

/** Documents & checklist stage: what this tender needs, the files for each item (with versions), then mark as submitted. */
export function DocumentsStageTab({ tender: t }: TabProps) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const items = useChecklist(t.id);
  const docs = useTenderDocuments(t.id, { module: 'documents' });
  const deletion = useDeleteVersions({ tender: t, docs: docs.data });
  const invalidateTender = useInvalidateTender();
  const navigate = useNavigate();
  const [editing, setEditing] = React.useState<Partial<ChecklistItem> | null>(null);
  const [reviewing, setReviewing] = React.useState<ChecklistItem | null>(null);
  const [naItem, setNaItem] = React.useState<ChecklistItem | null>(null);
  const [reopening, setReopening] = React.useState<ChecklistItem | null>(null);
  const [linking, setLinking] = React.useState<ChecklistItem | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [preview, setPreview] = React.useState<{ doc: TenderDocument; versionId?: string | null; acceptedId?: string | null } | null>(null);

  const open = canEditStage(t, 'checklist');
  const canEdit = open && can('checklist', 'update');
  const canReview = open && can('document_reviews', 'update');
  const canSubmit = canEdit && t.overall_status === 'DOCUMENT_PREPARATION';
  const early = isBefore(t.overall_status, 'DOCUMENT_PREPARATION');
  const list = React.useMemo(() => items.data ?? [], [items.data]);
  const profiles = useProfiles();
  const [search, setSearch] = React.useState('');
  // Each item keeps its checklist number while the list is filtered.
  const numbers = React.useMemo(() => new Map(list.map((i, idx) => [i.id, idx + 1])), [list]);
  // Checklist numbers of the items linked to each document. Two items on one document share every upload.
  const itemsByDoc = React.useMemo(() => {
    const m = new Map<string, number[]>();
    list.forEach((i, idx) => {
      if (i.document_id) m.set(i.document_id, [...(m.get(i.document_id) ?? []), idx + 1]);
    });
    return m;
  }, [list]);
  const filtered = React.useMemo(() => {
    const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return list;
    return list.filter((i) => {
      const doc = docs.data?.find((d) => d.id === i.document_id);
      const haystack = [
        String(numbers.get(i.id) ?? ''),
        i.title,
        i.description,
        i.clause_ref,
        docCategoryLabel(i.category),
        statusLabel(i.status),
        i.is_mandatory ? 'mandatory' : 'optional',
        i.owner_id ? profileName(profiles.data, i.owner_id) : '',
        ...uploadedVersions(doc ?? {}).map((v) => v.original_filename),
      ].filter(Boolean).join(' ').toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [list, search, numbers, docs.data, profiles.data]);
  const pager = useClientPagination(filtered, 25);
  // Bulk delete: the database refuses accepted / N/A items and locked tenders, so only offer the rest.
  const canDelete = canEdit && can('checklist', 'delete');
  const deletableIds = React.useMemo(
    () => (canDelete ? list.filter((i) => !CHECKLIST_DONE.includes(i.status)).map((i) => i.id) : []),
    [canDelete, list],
  );
  const selection = useRowSelection(deletableIds);
  const confirm = useConfirm();
  const removeMany = useAction(async (ids: string[]) => {
    const deleted = await deleteChecklistItems(ids);
    if (deleted < ids.length) toast.warning(`${ids.length - deleted} item(s) could not be deleted (no permission or already removed)`);
    return deleted;
  }, {
    onSuccess: async (deleted) => {
      selection.clear();
      if (deleted) toast.success(deleted === 1 ? '1 checklist item deleted' : `${deleted} checklist items deleted`);
      await refresh();
    },
  });
  async function askRemoveMany() {
    const ids = selection.selected;
    const chosen = list.filter((i) => ids.includes(i.id));
    const linked = chosen.filter((i) => i.document_id).length;
    const ok = await confirm({
      title: ids.length === 1 ? 'Delete 1 checklist item?' : `Delete ${ids.length} checklist items?`,
      description: (
        <>
          <ul className="max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5 text-muted">
            {chosen.map((i) => <li key={i.id}>#{numbers.get(i.id)} {i.title}</li>)}
          </ul>
          {linked > 0 && <p className="mt-2">Uploaded files stay in All documents; only the checklist items are removed.</p>}
        </>
      ),
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (ok) removeMany.mutate(ids);
  }
  const onSearch = (value: string) => {
    setSearch(value);
    pager.setPage(0);
  };

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: checklistKeys.all(t.id) }),
      qc.invalidateQueries({ queryKey: tenderKeys.documentsBase(t.id) }),
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);


  if (items.isLoading) return <LoadingState />;
  if (items.error) return <ErrorState error={items.error} onRetry={() => items.refetch()} />;
  const mandatory = list.filter((i) => i.is_mandatory);
  const done = mandatory.filter((i) => CHECKLIST_DONE.includes(i.status) && !(i.expiry_date && i.expiry_date < today())).length;
  const blockerCount = mandatory.length - done;
  const pct = mandatory.length ? Math.round((done / mandatory.length) * 100) : 0;

  return (
    <div className="space-y-5">
      {early && can('checklist', 'update') && (
        <p className="rounded-md bg-sunken px-4 py-3 text-[13px] text-muted">
          You can build the checklist and upload documents now. Marking the tender as submitted opens once feasibility is marked yes and the quotation is final.
        </p>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-5 px-5 py-4">
          <div className="min-w-56 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm font-semibold">Mandatory items ready</p>
              <p className="text-sm tabular"><span className="font-semibold">{done}</span><span className="text-muted"> / {mandatory.length}</span></p>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-label="Mandatory items ready" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-2 text-xs text-muted">
              {t.overall_status === 'SUBMITTED' ? 'Submitted. The checklist and its documents are locked.'
                : !open ? 'Read only at this stage.'
                : list.length === 0 ? 'Add the documents this tender asks for.'
                : blockerCount > 0 ? `${blockerCount} mandatory item(s) still need a document that is accepted, or to be marked not applicable.`
                : early ? 'Everything mandatory is ready. Submitting opens at the documents stage.'
                : 'Everything mandatory is ready. Mark the tender as submitted once it is filed on the portal.'}
            </p>
          </div>
          {canSubmit && (
            <Button variant="success" size="lg" disabled={blockerCount > 0 || list.length === 0} onClick={() => setSubmitting(true)}>
              <Send className="h-4 w-4" /> Mark as submitted
            </Button>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Checklist"
          description="Every document this tender needs. Upload the file for each item (a new upload adds a version), then accept it. Accepted versions are what gets submitted."
          actions={canEdit && can('checklist', 'create') && (
            <Button size="sm" onClick={() => setEditing({ is_mandatory: true, category: 'OTHER' })}><Plus className="h-4 w-4" /> Add item</Button>
          )}
        />
        {list.length > 0 && (
          <div className="border-b border-border p-3">
            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-faint" aria-hidden />
              <Input
                className="pr-9 pl-9"
                type="search"
                placeholder="Search item, description, clause, status, owner or file"
                value={search}
                onChange={(e) => onSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && onSearch('')}
                aria-label="Search checklist"
              />
              {search && (
                <button type="button" className="absolute top-2 right-2 rounded p-0.5 text-muted hover:text-ink" aria-label="Clear search" onClick={() => onSearch('')}>
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {search.trim() && (
              <p className="mt-2 text-xs text-muted" aria-live="polite">{filtered.length} of {list.length} item{list.length === 1 ? '' : 's'} match</p>
            )}
          </div>
        )}
        {list.length === 0 ? (
          <EmptyState title="No checklist items yet" description={open ? 'Add each document the tender asks for: registrations, EMD, tender fee, experience certificates, declarations…' : undefined} />
        ) : filtered.length === 0 ? (
          <EmptyState title="No matching items" description="Try a different word, or clear the search." action={<Button size="sm" variant="outline" onClick={() => onSearch('')}>Clear search</Button>} />
        ) : (
          <>
            <SelectionBar count={selection.count} noun={['item', 'items']} busy={removeMany.isPending} onClear={selection.clear} onDelete={askRemoveMany} />
            <Table>
              <thead><tr>{canDelete && (
                <Th className="w-8 pr-0">
                  <SelectAllCheckbox selection={selection} ids={pager.pagedRows.filter((i) => deletableIds.includes(i.id)).map((i) => i.id)} label="Select all deletable items on this page" />
                </Th>
              )}<Th className="w-10 pr-0">#</Th><Th>Item</Th><Th>Status</Th><Th>Document</Th><Th>Owner · due</Th><Th className="text-right">Actions</Th></tr></thead>
              <tbody>
                {pager.pagedRows.map((i, idx) => (
                  <ChecklistRow
                    key={i.id}
                    number={numbers.get(i.id) ?? pager.page * pager.pageSize + idx + 1}
                    item={i}
                    tender={t}
                    doc={docs.data?.find((d) => d.id === i.document_id)}
                    selection={canDelete ? selection : undefined}
                    sharedWith={i.document_id ? (itemsByDoc.get(i.document_id) ?? []).filter((n) => n !== numbers.get(i.id)) : []}
                    canEdit={canEdit}
                    canReview={canReview}
                    onOpen={() => setEditing(i)}
                    onLink={() => setLinking(i)}
                    onReview={() => setReviewing(i)}
                    onNotApplicable={() => setNaItem(i)}
                    onReopen={() => setReopening(i)}
                    onUploaded={refresh}
                    deletion={deletion}
                    onPreview={(doc, versionId) => openDocument(doc, versionId, () => setPreview({ doc, versionId, acceptedId: i.accepted_version_id }))}
                  />
                ))}
              </tbody>
            </Table>
            <Pagination page={pager.page} pageSize={pager.pageSize} total={pager.total} onPageChange={pager.setPage} onPageSizeChange={pager.setPageSize} label="items" />
          </>
        )}
      </Card>

      {editing && <ChecklistItemDialog tenderId={t.id} value={editing} editable={canEdit} onClose={() => setEditing(null)} onSaved={refresh} />}
      {deletion.dialog}
      {reviewing && <ChecklistReviewDialog item={reviewing} onClose={() => setReviewing(null)} onDone={refresh} />}
      {linking && <LinkDocumentDialog item={linking} docs={docs.data ?? []} itemsByDoc={itemsByDoc} onClose={() => setLinking(null)} onDone={refresh} />}
      <NotApplicableDialog item={naItem} onClose={() => setNaItem(null)} onDone={refresh} />
      <ReopenDialog item={reopening} onClose={() => setReopening(null)} onDone={refresh} />
      {preview && (
        <DocumentPreviewDialog doc={preview.doc} initialVersionId={preview.versionId} highlightVersionId={preview.acceptedId} onClose={() => setPreview(null)} />
      )}
      <ReasonDialog
        open={submitting}
        onOpenChange={setSubmitting}
        title="Mark this tender as submitted"
        description="Records the accepted version of every checklist document as the submitted bid. The tender, its checklist and documents are then locked."
        confirmLabel="Mark as submitted"
        required={false}
        onConfirm={async (note) => {
          await rpc('submit_tender', { p_tender_id: t.id, p_note: note || null });
          await invalidateTender(t.id);
          toast.success('Tender submitted');
          navigate(`/tenders/${t.id}/submitted`, { replace: true });
        }}
      />
    </div>
  );
}

function ChecklistRow({ number, item: i, tender: t, doc, selection, sharedWith, canEdit, canReview, onOpen, onLink, onReview, onNotApplicable, onReopen, onUploaded, deletion, onPreview }: {
  /** 1-based position in the whole checklist (not just the current page). */
  number: number;
  item: ChecklistItem;
  tender: Tender;
  doc: TenderDocument | undefined;
  /** Present when items can be selected for bulk delete. */
  selection?: RowSelection;
  /** Numbers of other checklist items linked to the same document. */
  sharedWith: number[];
  canEdit: boolean;
  canReview: boolean;
  onOpen: () => void;
  onLink: () => void;
  onReview: () => void;
  onNotApplicable: () => void;
  onReopen: () => void;
  onUploaded: () => unknown;
  deletion: VersionDeletion;
  onPreview: (doc: TenderDocument, versionId?: string | null) => void;
}) {
  const { can } = useAuth();
  const profiles = useProfiles();
  const [showVersions, setShowVersions] = React.useState(false);
  const expired = !!i.expiry_date && i.expiry_date < today();
  const isDone = CHECKLIST_DONE.includes(i.status);
  const versions = doc ? uploadedVersions(doc) : [];
  const latest = versions[0];
  const confirm = useConfirm();
  const shared = sharedWith.length > 0;
  const sharedLabel = `item${sharedWith.length === 1 ? '' : 's'} ${sharedWith.map((n) => `#${n}`).join(', ')}`;
  const unlink = useAction(() => rpc('unlink_checklist_document', { p_item_id: i.id }), {
    success: 'Document unlinked',
    onSuccess: onUploaded,
  });
  const onUnlink = async () => {
    const ok = await confirm({
      title: 'Unlink this document?',
      description: shared
        ? `“${i.title}” goes back to not started. The file stays on ${sharedLabel} and in All documents.`
        : `“${i.title}” goes back to not started. The file stays in All documents and can be linked again.`,
      confirmLabel: 'Unlink',
    });
    if (ok) unlink.mutate(undefined as never);
  };

  return (
    <>
    <tr className={selection?.isSelected(i.id) ? 'bg-accent-soft/60' : isDone ? 'bg-bg/40' : undefined}>
      {selection && (
        <Td className="w-8 pr-0 align-top">
          <Checkbox
            className="mt-0.5"
            checked={selection.isSelected(i.id)}
            disabled={isDone}
            title={isDone ? 'Reopen this item to delete it' : undefined}
            aria-label={isDone ? `${i.title} is ${statusLabel(i.status).toLowerCase()}; reopen it to delete` : `Select ${i.title}`}
            onCheckedChange={(v) => selection.toggle(i.id, v === true)}
          />
        </Td>
      )}
      <Td className="w-10 pr-0 align-top font-medium text-muted tabular">{number}</Td>
      <Td className="max-w-sm min-w-60">
        <button className="text-left font-medium hover:underline hover:decoration-accent hover:decoration-2 hover:underline-offset-4" onClick={onOpen}>{i.title}</button>
        {i.description && (
          <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-xs text-muted" title={i.description}>{i.description}</p>
        )}
        <div className="mt-1 flex flex-wrap gap-1">
          {i.is_mandatory ? <Badge tone="neutral" dot={false} className="bg-ink/[.06] text-ink">Mandatory</Badge> : <Badge dot={false}>Optional</Badge>}
          <Badge dot={false}>{docCategoryLabel(i.category)}</Badge>
          {i.signature_required && <Badge dot={false}>Signature</Badge>}
          {i.notarization_required && <Badge dot={false}>Notarised</Badge>}
          {i.original_required && <Badge dot={false}>Original</Badge>}
          {i.clause_ref && <Badge dot={false}>Clause {i.clause_ref}</Badge>}
          {i.expiry_date && <Badge tone={expired ? 'danger' : 'neutral'} dot={expired}>{expired ? 'Expired' : 'Expires'} {fmtDate(i.expiry_date)}</Badge>}
        </div>
        {i.rejection_reason && !isDone && <p className="mt-1 text-xs text-danger-ink">Review: {i.rejection_reason}</p>}
        {i.status === 'NOT_APPLICABLE' && i.na_reason && <p className="mt-1 text-xs text-muted">Not applicable: {i.na_reason}</p>}
      </Td>
      <Td><StatusBadge status={expired && i.status === 'ACCEPTED' ? 'EXPIRED' : i.status} /></Td>
      <Td className="max-w-52">
        {doc && latest ? (
          <div className="min-w-0">
            <button
              type="button"
              className="inline-flex max-w-full items-center gap-1.5 text-left hover:underline hover:decoration-accent hover:decoration-2 hover:underline-offset-4"
              onClick={() => onPreview(doc, i.accepted_version_id ?? latest.id)}
            >
              <Eye className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
              <span className="truncate">{latest.original_filename}</span>
            </button>
            <button
              type="button"
              className="mt-0.5 inline-flex items-center gap-0.5 text-xs text-muted hover:text-ink"
              aria-expanded={showVersions}
              onClick={() => setShowVersions((x) => !x)}
            >
              {showVersions ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              v{latest.version_no} · {versions.length} version{versions.length === 1 ? '' : 's'}
            </button>
          </div>
        ) : doc ? <Badge tone="warning">Upload pending</Badge> : <span className="text-muted">—</span>}
        {shared && (
          <p className="mt-1 rounded bg-warning-soft px-1.5 py-0.5 text-xs text-ink">
            Same file as {sharedLabel}. A new version shows on both.
          </p>
        )}
      </Td>
      <Td className="text-[13px] whitespace-nowrap">
        <div>{i.owner_id ? profileName(profiles.data, i.owner_id) : <span className="text-muted">No owner</span>}</div>
        {i.due_date && (
          <div className="text-xs text-muted">
            Due {fmtDate(i.due_date)}
            {i.due_date < today() && !isDone && <Badge tone="danger" className="ml-1">Overdue</Badge>}
          </div>
        )}
      </Td>
      <Td>
        <div className="flex flex-wrap justify-end gap-1">
          {canEdit && !isDone && (
            <>
              {can('documents', 'create') && (
                <UploadButton
                  target={i.document_id ? { documentId: i.document_id } : { tenderId: t.id, moduleKey: 'documents', category: DOC_CATEGORIES.includes(i.category) ? i.category : 'OTHER', title: i.title }}
                  label={i.document_id ? 'New version' : 'Upload'}
                  onDone={async ({ documentId }) => {
                    try {
                      if (!i.document_id) await rpc('link_checklist_document', { p_item_id: i.id, p_document_id: documentId });
                    } catch (e) {
                      toast.error(errorMessage(e));
                    }
                    await onUploaded();
                    // A new version of an existing document: offer to delete the older ones.
                    if (i.document_id) deletion.requestDelete({ documentId: i.document_id, afterUpload: true });
                  }}
                />
              )}
              {!i.document_id && <Button size="sm" variant="ghost" onClick={onLink}><Link2 className="h-4 w-4" /> Link</Button>}
              {i.document_id && (
                <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Unlink document from ${i.title}`} title="Unlink document" disabled={unlink.isPending} onClick={onUnlink}>
                  <Unlink className="h-4 w-4" />
                </Button>
              )}
            </>
          )}
          {canReview && REVIEWABLE.includes(i.status) && i.document_id && <Button size="sm" variant="success" onClick={onReview}>Review</Button>}
          {canReview && !isDone && <Button size="sm" variant="ghost" onClick={onNotApplicable}>N/A</Button>}
          {canReview && isDone && <Button size="sm" variant="ghost" onClick={onReopen}>Reopen</Button>}
        </div>
      </Td>
    </tr>
    {showVersions && doc && versions.map((v) => (
      <tr key={v.id} className="bg-bg/60">
        {selection && <Td />}
        <Td />
        <Td className="pl-8 text-xs" colSpan={2}>
          <span className="font-medium tabular">v{v.version_no}</span> · {v.original_filename} · {fileSize(v.size_bytes)}
          {v.id === i.accepted_version_id && <Badge tone="success" className="ml-2">Accepted</Badge>}
          {v.id === doc.current_version_id && v.id !== i.accepted_version_id && <Badge className="ml-2" dot={false}>Latest</Badge>}
        </Td>
        <Td className="text-xs" colSpan={2}>{fmtDateTime(v.uploaded_at)} · {profileName(profiles.data, v.uploaded_by)}</Td>
        <Td>
          <div className="flex justify-end gap-1">
            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Preview version ${v.version_no}`} onClick={() => onPreview(doc, v.id)}><Eye className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Download version ${v.version_no}`} onClick={() => downloadFile(v.id).catch((e) => toast.error(errorMessage(e)))}><Download className="h-4 w-4" /></Button>
            {deletion.isDeletable(doc, v.id) && <DeleteVersionButton versionNo={v.version_no} onClick={() => deletion.requestDelete({ documentId: doc.id, preselect: [v.id] })} />}
          </div>
        </Td>
      </tr>
    ))}
    </>
  );
}

/** Link a file already uploaded to the tender to a checklist item. */
function LinkDocumentDialog({ item, docs, itemsByDoc, onClose, onDone }: {
  item: ChecklistItem;
  docs: TenderDocument[];
  itemsByDoc: Map<string, number[]>;
  onClose: () => void;
  onDone: () => unknown;
}) {
  const uploaded = docs.filter((d) => d.current_version_id);
  const link = useAction((documentId: string) => rpc('link_checklist_document', { p_item_id: item.id, p_document_id: documentId }), {
    success: 'Document linked',
    onSuccess: async () => {
      await onDone();
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Link a document to “${item.title}”`}
      description="Use a file already uploaded to this tender. A file linked to two items is shared: a new version of it shows on both. For a separate file, use Upload instead."
    >
      <ul className="space-y-1">
        {uploaded.map((d) => (
          <li key={d.id}>
            <ListButton disabled={link.isPending} onClick={() => link.mutate(d.id)}>
              <span>{d.title}</span> <span className="text-xs text-muted">{docCategoryLabel(d.category)}</span>
              {itemsByDoc.has(d.id) && (
                <span className="text-xs font-medium text-ink"> · Linked to item {itemsByDoc.get(d.id)!.map((n) => `#${n}`).join(', ')}</span>
              )}
            </ListButton>
          </li>
        ))}
        {uploaded.length === 0 && <li className="text-sm text-muted">No uploaded documents on this tender yet.</li>}
      </ul>
    </Dialog>
  );
}
