import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Eye, FileText } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { canPreview, downloadFile } from '@/lib/fileService';
import { useAction } from '@/lib/useAction';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/layout';
import { LoadingState } from '@/components/common';
import { useTenderDocuments } from '@/features/tenders/api';
import type { OverallStatus, TenderDocument } from '@/types/tender';
import { DocumentPreviewDialog, fileSize, uploadedVersions } from './DocumentPreview';
import { TENDER_DOC_CATEGORY } from './TenderDocuments';

/** Number of tender documents (received with the tender) per tender, for the rows on screen. One query per page. */
export function useTenderDocumentCounts(tenderIds: string[]) {
  const key = [...tenderIds].sort();
  return useQuery({
    queryKey: ['tenders', 'document-counts', key],
    enabled: key.length > 0,
    queryFn: async () => {
      const rows = (await unwrap(
        supabase.from('documents').select('tender_id').in('tender_id', key).eq('category', TENDER_DOC_CATEGORY)
          .is('archived_at', null).not('current_version_id', 'is', null),
      )) as { tender_id: string }[];
      const counts: Record<string, number> = {};
      for (const r of rows) counts[r.tender_id] = (counts[r.tender_id] ?? 0) + 1;
      return counts;
    },
  });
}

/**
 * Tender list cell: document count; click to see the tender's documents (and, once submitted, the submitted ones)
 * and preview them without opening the tender.
 */
export function TenderDocsCell({ tenderId, title, status, count }: { tenderId: string; title: string; status: OverallStatus; count: number | undefined }) {
  const [open, setOpen] = React.useState(false);
  const submitted = status === 'SUBMITTED';
  if (!count && !submitted) return <span className="text-muted">—</span>;
  return (
    // Stops the row click (which opens the tender) while using the documents control.
    <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Button
        size="sm"
        variant="outline"
        className="h-7 gap-1.5 px-2 text-[13px]"
        aria-label={`Documents of ${title}`}
        onClick={() => setOpen(true)}
      >
        <FileText className="h-3.5 w-3.5" /> {count ?? 0}
      </Button>
      {open && <TenderDocsDialog tenderId={tenderId} title={title} submitted={submitted} onClose={() => setOpen(false)} />}
    </div>
  );
}

interface SubmittedDoc {
  item_id: string;
  title: string;
  status: string;
  document_id: string | null;
  version_id: string | null;
  filename: string | null;
  mime_type: string | null;
  size_bytes: number | null;
}

function TenderDocsDialog({ tenderId, title, submitted, onClose }: { tenderId: string; title: string; submitted: boolean; onClose: () => void }) {
  const docs = useTenderDocuments(tenderId, { module: 'documents' });
  const submission = useQuery({
    queryKey: ['tender', tenderId, 'submission'],
    enabled: submitted,
    queryFn: async () =>
      (await unwrap(supabase.from('tender_submissions').select('documents').eq('tender_id', tenderId).maybeSingle())) as { documents: SubmittedDoc[] } | null,
  });
  const [preview, setPreview] = React.useState<{ doc: TenderDocument; versionId?: string } | null>(null);
  const download = useAction((versionId: string) => downloadFile(versionId));

  const all = docs.data ?? [];
  const tenderDocs = all.filter((d) => d.category === TENDER_DOC_CATEGORY && d.current_version_id);
  const sent = (submission.data?.documents ?? []).filter((d) => d.status === 'ACCEPTED' && d.version_id);

  const row = (key: string, name: string, meta: string, mime: string | null, versionId: string, doc: TenderDocument | undefined) => (
    <li key={key} className="flex items-center gap-3 px-3 py-2 text-sm">
      <FileText className="h-4 w-4 shrink-0 text-muted" aria-hidden />
      <div className="min-w-0 flex-1">
        {doc ? (
          <button type="button" className="block max-w-full truncate text-left font-medium hover:underline hover:decoration-accent hover:decoration-2 hover:underline-offset-4" onClick={() => setPreview({ doc, versionId })}>
            {name}
          </button>
        ) : <span className="block truncate font-medium">{name}</span>}
        <span className="text-xs text-muted">{meta}</span>
      </div>
      {doc && canPreview(mime) && (
        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Preview ${name}`} title="Preview" onClick={() => setPreview({ doc, versionId })}><Eye className="h-4 w-4" /></Button>
      )}
      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Download ${name}`} title="Download" disabled={download.isPending} onClick={() => download.mutate(versionId)}><Download className="h-4 w-4" /></Button>
    </li>
  );

  return (
    <>
      <Dialog open onOpenChange={(o) => !o && onClose()} title={title} description="Click a document to preview it." wide
        footer={<Button variant="outline" onClick={onClose}>Close</Button>}>
        {docs.isLoading || (submitted && submission.isLoading) ? <LoadingState rows={3} /> : (
          <div className="space-y-5">
            <section>
              <h4 className="mb-2 text-[13px] font-semibold">Tender documents</h4>
              {tenderDocs.length === 0 ? <p className="text-[13px] text-muted">None uploaded.</p> : (
                <ul className="divide-y divide-border rounded-md border border-border">
                  {tenderDocs.map((d) => {
                    const v = uploadedVersions(d).find((x) => x.id === d.current_version_id) ?? uploadedVersions(d)[0];
                    return v ? row(d.id, d.title, `${v.original_filename} · ${fileSize(v.size_bytes)}`, v.mime_type, v.id, d) : null;
                  })}
                </ul>
              )}
            </section>
            {submitted && (
              <section>
                <h4 className="mb-2 text-[13px] font-semibold">Submitted documents</h4>
                {sent.length === 0 ? <p className="text-[13px] text-muted">No documents recorded with the submission.</p> : (
                  <ul className="divide-y divide-border rounded-md border border-border">
                    {sent.map((s) => row(
                      s.item_id, s.title, `${s.filename ?? ''}${s.size_bytes ? ` · ${fileSize(s.size_bytes)}` : ''}`,
                      s.mime_type, s.version_id!, all.find((d) => d.id === s.document_id),
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        )}
      </Dialog>
      {preview && <DocumentPreviewDialog doc={preview.doc} initialVersionId={preview.versionId} onClose={() => setPreview(null)} />}
    </>
  );
}
