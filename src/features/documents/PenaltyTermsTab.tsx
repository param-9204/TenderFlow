import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronDown, ChevronRight, Download, Eye, Link2, Plus, Unlink } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { downloadFile } from '@/lib/fileService';
import { fmtDate, fmtDateTime } from '@/lib/dates';
import { errorMessage } from '@/lib/utils';
import { canEditStage } from '@/lib/workflow';
import { useAction } from '@/lib/useAction';
import { MAX_LEN } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form-controls';
import { Badge, Card, CardHeader, Dialog, Table, Td, Th } from '@/components/ui/layout';
import { EmptyState, ErrorState, LoadingState } from '@/components/common';
import { Pagination, useClientPagination } from '@/components/Pagination';
import { ListButton } from '@/components/ui/popover';
import { StatusBadge } from '@/components/StatusBadge';
import type { Tender, TenderDocument } from '@/types/tender';
import { useProfiles, profileName } from '@/features/users/api';
import { tenderKeys, useTenderDocuments } from '@/features/tenders/api';
import type { TabProps } from '@/features/tenders/types';
import { UploadButton } from './UploadButton';
import { DocumentTable } from './DocumentsTab';
import { DeleteVersionButton, useDeleteVersions, type VersionDeletion } from './DeleteVersions';
import { PenaltyTermDialog } from './PenaltyTermDialog';
import { DocumentPreviewDialog, fileSize, openDocument, uploadedVersions } from './DocumentPreview';
import {
  docCategoryLabel,
  penaltyKindLabel,
  penaltyTermsKeys,
  savePenaltyTerm,
  usePenaltyTerms,
  type PenaltyTermItem,
  type PenaltyTermKind,
} from './api';

const today = () => new Date().toISOString().slice(0, 10);
const PT_DOC_CATEGORIES = ['PENALTY', 'TERMS_AND_CONDITIONS'] as const;
const REVIEWED_STATUSES = ['ACKNOWLEDGED', 'MITIGATED', 'NOT_APPLICABLE'];

/** Penalty, terms & conditions stage: track penalty clauses and contractual terms with linked documents and details. */
export function PenaltyTermsTab({ tender: t }: TabProps) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const items = usePenaltyTerms(t.id);
  const docs = useTenderDocuments(t.id, { module: 'documents' });
  const deletion = useDeleteVersions({ tender: t, docs: docs.data });

  const [filter, setFilter] = React.useState<'ALL' | PenaltyTermKind>('ALL');
  const [editing, setEditing] = React.useState<Partial<PenaltyTermItem> | null>(null);
  const [linking, setLinking] = React.useState<PenaltyTermItem | null>(null);
  const [preview, setPreview] = React.useState<{ doc: TenderDocument; versionId?: string | null } | null>(null);

  const open = canEditStage(t, 'documents');
  const canCreate = open && can('documents', 'create');
  const canEdit = open && can('documents', 'update');

  const list = React.useMemo(() => items.data ?? [], [items.data]);
  const filtered = React.useMemo(
    () => (filter === 'ALL' ? list : list.filter((i) => i.kind === filter)),
    [list, filter],
  );
  const pager = useClientPagination(filtered, 25);

  const ptDocs = React.useMemo(
    () => (docs.data ?? []).filter((d) => d.category === 'PENALTY' || d.category === 'TERMS_AND_CONDITIONS'),
    [docs.data],
  );

  const refreshTerms = () => qc.invalidateQueries({ queryKey: penaltyTermsKeys.all(t.id) });
  const refreshWithDocs = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: penaltyTermsKeys.all(t.id) }),
      qc.invalidateQueries({ queryKey: tenderKeys.documentsBase(t.id) }),
    ]);

  if (items.isLoading) return <LoadingState />;
  if (items.error) return <ErrorState error={items.error} onRetry={() => items.refetch()} />;

  const penaltiesCount = list.filter((i) => i.kind === 'PENALTY').length;
  const termsCount = list.filter((i) => i.kind === 'TERMS').length;
  const reviewedCount = list.filter((i) => REVIEWED_STATUSES.includes(i.status)).length;
  const pct = list.length ? Math.round((reviewedCount / list.length) * 100) : 0;

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-center gap-5 px-5 py-4">
          <div className="min-w-56 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm font-semibold">Terms &amp; penalties reviewed</p>
              <p className="text-sm tabular">
                <span className="font-semibold">{reviewedCount}</span>
                <span className="text-muted"> / {list.length}</span>
              </p>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-label="Terms & penalties reviewed" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-2 text-xs text-muted">
              {!open
                ? 'Read only at this stage.'
                : list.length === 0
                  ? 'Add penalty clauses, liquidated damages, and contractual terms & conditions from the tender.'
                  : `${penaltiesCount} penalt${penaltiesCount === 1 ? 'y' : 'ies'} · ${termsCount} term${termsCount === 1 ? '' : 's'} & condition${termsCount === 1 ? '' : 's'}.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by type">
            {([
              { key: 'ALL', label: `All (${list.length})` },
              { key: 'PENALTY', label: `Penalties (${penaltiesCount})` },
              { key: 'TERMS', label: `Terms & conditions (${termsCount})` },
            ] as const).map((opt) => (
              <Button
                key={opt.key}
                size="sm"
                variant={filter === opt.key ? 'default' : 'outline'}
                onClick={() => {
                  setFilter(opt.key);
                  pager.setPage(1);
                }}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Penalty, terms & conditions"
          description="Record penalty clauses, SLA deductions, and key terms & conditions, and attach or link supporting documents with version history."
          actions={canCreate && (
            <Button size="sm" onClick={() => setEditing({ kind: 'PENALTY', severity: 'MEDIUM', status: 'OPEN' })}>
              <Plus className="h-4 w-4" /> Add item
            </Button>
          )}
        />
        {filtered.length === 0 ? (
          <EmptyState
            title={list.length === 0 ? 'No penalty or terms items yet' : 'No matching items'}
            description={open && list.length === 0 ? 'Add liquidated damages, SLA penalties, payment terms, warranty clauses, and attach the relevant documents…' : undefined}
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Item</Th>
                  <Th>Severity · Status</Th>
                  <Th>Document</Th>
                  <Th>Owner · due</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </thead>
              <tbody>
                {pager.pagedRows.map((i) => (
                  <PenaltyTermRow
                    key={i.id}
                    item={i}
                    tender={t}
                    doc={docs.data?.find((d) => d.id === i.document_id)}
                    canEdit={canEdit}
                    onOpen={() => setEditing(i)}
                    onLink={() => setLinking(i)}
                    onUpdated={refreshWithDocs}
                    deletion={deletion}
                    onPreview={(doc, versionId) => openDocument(doc, versionId, () => setPreview({ doc, versionId }))}
                  />
                ))}
              </tbody>
            </Table>
            <Pagination page={pager.page} pageSize={pager.pageSize} total={pager.total} onPageChange={pager.setPage} onPageSizeChange={pager.setPageSize} label="items" />
          </>
        )}
      </Card>

      <PenaltyTermsDocumentsCard tender={t} docs={ptDocs} canUpload={canCreate} />

      {editing && (
        <PenaltyTermDialog
          tenderId={t.id}
          value={editing}
          editable={canEdit}
          onClose={() => setEditing(null)}
          onSaved={refreshTerms}
        />
      )}
      {linking && (
        <LinkPenaltyDocumentDialog
          tenderId={t.id}
          item={linking}
          docs={docs.data ?? []}
          onClose={() => setLinking(null)}
          onDone={refreshTerms}
        />
      )}
      {preview && (
        <DocumentPreviewDialog
          doc={preview.doc}
          initialVersionId={preview.versionId}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}

function PenaltyTermRow({ item: i, tender: t, doc, canEdit, onOpen, onLink, onUpdated, deletion, onPreview }: {
  item: PenaltyTermItem;
  tender: Tender;
  doc: TenderDocument | undefined;
  canEdit: boolean;
  onOpen: () => void;
  onLink: () => void;
  onUpdated: () => unknown;
  deletion: VersionDeletion;
  onPreview: (doc: TenderDocument, versionId?: string | null) => void;
}) {
  const { can } = useAuth();
  const profiles = useProfiles();
  const [showVersions, setShowVersions] = React.useState(false);
  const versions = doc ? uploadedVersions(doc) : [];
  const latest = versions[0];

  const unlink = useAction(
    () => savePenaltyTerm(t.id, i.id, { document_id: null }),
    { success: 'Document unlinked', onSuccess: onUpdated },
  );

  return (
    <>
      <tr>
        <Td className="max-w-sm min-w-60">
          <button
            type="button"
            className="text-left font-medium hover:underline hover:decoration-accent hover:decoration-2 hover:underline-offset-4"
            onClick={onOpen}
          >
            {i.title}
          </button>
          {i.description && (
            <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-xs text-muted" title={i.description}>{i.description}</p>
          )}
          <div className="mt-1 flex flex-wrap gap-1">
            <Badge tone={i.kind === 'PENALTY' ? 'warning' : 'info'} dot={false}>{penaltyKindLabel(i.kind)}</Badge>
            {i.clause_ref && <Badge dot={false}>Clause {i.clause_ref}</Badge>}
            {i.penalty_amount && <Badge dot={false}>{i.penalty_amount}</Badge>}
          </div>
        </Td>
        <Td>
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={i.severity} />
            <StatusBadge status={i.status} />
          </div>
        </Td>
        <Td className="max-w-52">
          {doc && latest ? (
            <div className="min-w-0">
              <button
                type="button"
                className="inline-flex max-w-full items-center gap-1.5 text-left hover:underline hover:decoration-accent hover:decoration-2 hover:underline-offset-4"
                onClick={() => onPreview(doc, latest.id)}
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
        </Td>
        <Td className="text-[13px] whitespace-nowrap">
          <div>{i.owner_id ? profileName(profiles.data, i.owner_id) : <span className="text-muted">No owner</span>}</div>
          {i.due_date && (
            <div className="text-xs text-muted">
              Due {fmtDate(i.due_date)}
              {i.due_date < today() && i.status === 'OPEN' && <Badge tone="danger" className="ml-1">Overdue</Badge>}
            </div>
          )}
        </Td>
        <Td>
          <div className="flex flex-wrap justify-end gap-1">
            {canEdit && can('documents', 'create') && (
              <UploadButton
                target={
                  i.document_id
                    ? { documentId: i.document_id }
                    : {
                        tenderId: t.id,
                        moduleKey: 'documents',
                        category: i.kind === 'PENALTY' ? 'PENALTY' : 'TERMS_AND_CONDITIONS',
                        title: i.title,
                      }
                }
                label={i.document_id ? 'New version' : 'Upload'}
                onDone={async ({ documentId }) => {
                  try {
                    if (!i.document_id) await savePenaltyTerm(t.id, i.id, { document_id: documentId });
                  } catch (e) {
                    toast.error(errorMessage(e));
                  }
                  await onUpdated();
                  if (i.document_id) deletion.requestDelete({ documentId: i.document_id, afterUpload: true });
                }}
              />
            )}
            {canEdit && !i.document_id && (
              <Button size="sm" variant="ghost" onClick={onLink}><Link2 className="h-4 w-4" /> Link</Button>
            )}
            {canEdit && i.document_id && (
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 text-muted hover:text-ink"
                aria-label={`Unlink document from ${i.title}`}
                title="Unlink document"
                disabled={unlink.isPending}
                onClick={() => unlink.mutate(undefined as never)}
              >
                <Unlink className="h-4 w-4" />
              </Button>
            )}
          </div>
        </Td>
      </tr>
      {showVersions && doc && versions.map((v) => (
        <tr key={v.id} className="bg-bg/60">
          <Td className="pl-8 text-xs" colSpan={2}>
            <span className="font-medium tabular">v{v.version_no}</span> · {v.original_filename} · {fileSize(v.size_bytes)}
            {v.id === doc.current_version_id && <Badge className="ml-2" tone="success">Latest</Badge>}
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

/** Supporting files specifically uploaded under Penalty or Terms & conditions categories. */
function PenaltyTermsDocumentsCard({ tender: t, docs, canUpload }: { tender: Tender; docs: TenderDocument[]; canUpload: boolean }) {
  const qc = useQueryClient();
  const [category, setCategory] = React.useState<(typeof PT_DOC_CATEGORIES)[number]>('PENALTY');
  const [title, setTitle] = React.useState('');

  return (
    <Card>
      <CardHeader
        title="Penalty & terms documents"
        description="PDF, Word, Excel, images, CSV or ZIP up to 50 MB. Stored privately."
        actions={canUpload && (
          <div className="flex flex-wrap items-center gap-2">
            <Select
              className="h-8 w-44 py-0 text-[13px]"
              aria-label="Category"
              value={category}
              onValueChange={(v) => setCategory(v as (typeof PT_DOC_CATEGORIES)[number])}
              options={PT_DOC_CATEGORIES.map((c) => ({ value: c, label: docCategoryLabel(c) }))}
            />
            <Input
              className="h-8 w-44 text-[13px]"
              aria-label="Title"
              maxLength={MAX_LEN.title}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (optional)"
            />
            <UploadButton
              target={{ tenderId: t.id, moduleKey: 'documents', category, title }}
              variant="default"
              onDone={async () => {
                setTitle('');
                await qc.invalidateQueries({ queryKey: tenderKeys.documentsBase(t.id) });
              }}
            />
          </div>
        )}
      />
      {docs.length === 0 ? (
        <EmptyState title="No penalty or terms files uploaded" />
      ) : (
        <DocumentTable docs={docs} tender={t} canUpload={canUpload} />
      )}
    </Card>
  );
}

/** Link a file already uploaded to the tender to a penalty / terms item. */
function LinkPenaltyDocumentDialog({ tenderId, item, docs, onClose, onDone }: {
  tenderId: string;
  item: PenaltyTermItem;
  docs: TenderDocument[];
  onClose: () => void;
  onDone: () => unknown;
}) {
  const uploaded = docs.filter((d) => d.current_version_id);
  const link = useAction(
    (documentId: string) => savePenaltyTerm(tenderId, item.id, { document_id: documentId }),
    {
      success: 'Document linked',
      onSuccess: async () => {
        await onDone();
        onClose();
      },
    },
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`Link a document to “${item.title}”`} description="Use a file already uploaded to this tender.">
      <ul className="space-y-1">
        {uploaded.map((d) => (
          <li key={d.id}>
            <ListButton disabled={link.isPending} onClick={() => link.mutate(d.id)}>
              <span>{d.title}</span> <span className="text-xs text-muted">{docCategoryLabel(d.category)}</span>
            </ListButton>
          </li>
        ))}
        {uploaded.length === 0 && <li className="text-sm text-muted">No uploaded documents on this tender yet.</li>}
      </ul>
    </Dialog>
  );
}
