import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Download, Eye, History } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { downloadFile } from '@/lib/fileService';
import { fmtDate, fmtDateTime } from '@/lib/dates';
import { canEditStage } from '@/lib/workflow';
import { useAction } from '@/lib/useAction';
import { MAX_LEN } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form-controls';
import { Badge, Card, CardHeader, Table, Td, Th } from '@/components/ui/layout';
import { EmptyState, QueryView } from '@/components/common';
import { Pagination, useClientPagination } from '@/components/Pagination';
import { StatusBadge } from '@/components/StatusBadge';
import { useProfiles, profileName } from '@/features/users/api';
import { tenderKeys, useTenderDocuments } from '@/features/tenders/api';
import type { Tender, TenderDocument } from '@/types/tender';
import { UploadButton } from './UploadButton';
import { DOC_CATEGORIES, checklistKeys, docCategoryLabel } from './api';
import type { TabProps } from '@/features/tenders/types';
import { DocumentPreviewDialog, fileSize, openDocument } from './DocumentPreview';
import { DeleteVersionButton, useDeleteVersions } from './DeleteVersions';

/** "All documents" tab: every file uploaded to the tender, in one place. */
export function AllDocumentsTab({ tender }: TabProps) {
  return <GeneralDocumentsCard tender={tender} />;
}

/** Every file on the tender: source notice, corrigenda, and the files linked to checklist items. */
export function GeneralDocumentsCard({ tender: t }: { tender: Tender }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const docs = useTenderDocuments(t.id, { module: 'documents' });
  const [category, setCategory] = React.useState('TECHNICAL_PROPOSAL');
  const [title, setTitle] = React.useState('');
  const canUpload = can('documents', 'create') && canEditStage(t, 'documents');
  const refreshDocs = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: tenderKeys.documentsBase(t.id) }),
      qc.invalidateQueries({ queryKey: checklistKeys.all(t.id) }),
      qc.invalidateQueries({ queryKey: tenderKeys.lists }),
    ]);

  return (
    <Card>
      <CardHeader
        title="All tender files"
        description="PDF, Word, Excel, images, CSV or ZIP up to 50 MB. Stored privately."
        actions={canUpload && (
          <div className="flex flex-wrap items-center gap-2">
            <Select
              className="h-8 w-44 py-0 text-[13px]"
              aria-label="Category"
              value={category}
              onValueChange={(v) => setCategory(v)}
              options={DOC_CATEGORIES.map((c) => ({ value: c, label: docCategoryLabel(c) }))}
            />
            <Input className="h-8 w-44 text-[13px]" aria-label="Title" maxLength={MAX_LEN.title} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional)" />
            <UploadButton target={{ tenderId: t.id, moduleKey: 'documents', category, title }} variant="default" onDone={async () => { setTitle(''); await refreshDocs(); }} />
          </div>
        )}
      />
      <QueryView query={docs} empty={<EmptyState title="No files uploaded" />}>
        {(rows) => <DocumentTable docs={rows} tender={t} canUpload={canUpload} />}
      </QueryView>
    </Card>
  );
}

export function DocumentTable({ docs, tender, canUpload }: { docs: TenderDocument[]; tender: Tender; canUpload: boolean }) {
  const tenderId = tender.id;
  const deletion = useDeleteVersions({ tender, docs });
  const profiles = useProfiles();
  const qc = useQueryClient();
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<{ doc: TenderDocument; versionId: string } | null>(null);
  const { page, setPage, pageSize, setPageSize, total, pagedRows } = useClientPagination(docs, 25);

  const download = useAction((versionId: string) => downloadFile(versionId));
  const refreshDocs = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: tenderKeys.documentsBase(tenderId) }),
      qc.invalidateQueries({ queryKey: checklistKeys.all(tenderId) }),
      qc.invalidateQueries({ queryKey: tenderKeys.lists }),
    ]);

  return (
    <>
      <Table>
        <thead><tr><Th>File</Th><Th>Category</Th><Th>Version</Th><Th>Review</Th><Th>Uploaded</Th><Th className="text-right">Actions</Th></tr></thead>
        <tbody>
          {pagedRows.map((d) => {
            const versions = (d.document_versions ?? []).filter((v) => v.upload_status === 'UPLOADED');
            const current = versions.find((v) => v.id === d.current_version_id);
            return (
              <React.Fragment key={d.id}>
                <tr>
                  <Td>
                    <div className="font-medium">{d.title}</div>
                    {current && <div className="text-xs text-muted">{current.original_filename} · {(current.size_bytes / 1024).toFixed(0)} KB</div>}
                    {d.expiry_date && <Badge className="mt-1" tone={d.expiry_date < new Date().toISOString().slice(0, 10) ? 'danger' : 'neutral'}>Expires {fmtDate(d.expiry_date)}</Badge>}
                  </Td>
                  <Td>{docCategoryLabel(d.category)}</Td>
                  <Td className="tabular whitespace-nowrap">
                    {!current ? <Badge tone="warning">Upload pending</Badge> : versions.length > 1 ? (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded px-1 -mx-1 hover:bg-accent-soft"
                        aria-expanded={expanded === d.id}
                        onClick={() => setExpanded(expanded === d.id ? null : d.id)}
                        title="Show all versions"
                      >
                        v{current.version_no}
                        <span className="text-xs text-muted">· {versions.length} versions</span>
                        {expanded === d.id ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                      </button>
                    ) : `v${current.version_no}`}
                  </Td>
                  <Td><StatusBadge status={d.review_status} /></Td>
                  <Td className="text-[13px]">{current ? <>{fmtDateTime(current.uploaded_at)}<div className="text-xs text-muted">{profileName(profiles.data, current.uploaded_by)}</div></> : '—'}</Td>
                  <Td>
                    <div className="flex justify-end gap-1">
                      {current && <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Preview ${d.title}`} onClick={() => openDocument(d, current.id, () => setPreview({ doc: d, versionId: current.id }))}><Eye className="h-4 w-4" /></Button>}
                      {current && <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Download ${d.title}`} disabled={download.isPending} onClick={() => download.mutate(current.id)}><Download className="h-4 w-4" /></Button>}
                      {canUpload && (
                        <UploadButton
                          target={{ documentId: d.id }}
                          label="New version"
                          onDone={async () => {
                            await refreshDocs();
                            deletion.requestDelete({ documentId: d.id, afterUpload: true });
                          }}
                        />
                      )}
                      {versions.length > 1 && (
                        <Button size="sm" variant="ghost" aria-expanded={expanded === d.id} onClick={() => setExpanded(expanded === d.id ? null : d.id)}>
                          <History className="h-4 w-4" /> {expanded === d.id ? 'Hide versions' : `Versions (${versions.length})`}
                        </Button>
                      )}
                    </div>
                  </Td>
                </tr>
                {expanded === d.id && versions.map((v) => (
                  <tr key={v.id} className="bg-bg/60">
                    <Td className="pl-8 text-xs">
                      <span className="font-medium tabular">v{v.version_no}</span> · {v.original_filename}
                      {v.id === d.current_version_id && <Badge className="ml-2" tone="success">Latest</Badge>}
                    </Td>
                    <Td className="text-xs text-muted tabular" colSpan={3}>{fileSize(v.size_bytes)}</Td>
                    <Td className="text-xs">{fmtDateTime(v.uploaded_at)} · {profileName(profiles.data, v.uploaded_by)}</Td>
                    <Td className="text-right"><Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Preview version ${v.version_no}`} onClick={() => openDocument(d, v.id, () => setPreview({ doc: d, versionId: v.id }))}><Eye className="h-4 w-4" /></Button><Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Download version ${v.version_no}`} disabled={download.isPending} onClick={() => download.mutate(v.id)}><Download className="h-4 w-4" /></Button>{deletion.isDeletable(d, v.id) && <DeleteVersionButton versionNo={v.version_no} onClick={() => deletion.requestDelete({ documentId: d.id, preselect: [v.id] })} />}</Td>
                  </tr>
                ))}
              </React.Fragment>
            );
          })}
        </tbody>
      </Table>
      <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} label="files" />
      {preview && <DocumentPreviewDialog doc={preview.doc} initialVersionId={preview.versionId} onClose={() => setPreview(null)} />}
      {deletion.dialog}
    </>
  );
}
