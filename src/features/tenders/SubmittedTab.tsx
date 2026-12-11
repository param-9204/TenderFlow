import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, Download, Eye } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { supabase, unwrap } from '@/lib/supabase';
import { canPreview, downloadFile, openFileInNewTab } from '@/lib/fileService';
import { fmtDateTime } from '@/lib/dates';
import { fmtMoney } from '@/lib/money';
import { errorMessage } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardHeader, Table, Td, Th } from '@/components/ui/layout';
import { EmptyState, ErrorState, LoadingState } from '@/components/common';
import { useProfiles, profileName } from '@/features/users/api';
import { docCategoryLabel } from '@/features/documents/api';
import { DocumentPreviewDialog, fileSize } from '@/features/documents/DocumentPreview';
import { useFinalQuote } from '@/features/estimation/api';
import type { TenderDocument } from '@/types/tender';
import type { TabProps } from './types';
import { useTenderDocuments } from './api';

/** One checklist entry as recorded at submission. */
interface SubmittedDocument {
  item_id: string;
  title: string;
  category: string;
  clause_ref: string | null;
  is_mandatory: boolean;
  status: 'ACCEPTED' | 'NOT_APPLICABLE';
  na_reason: string | null;
  document_id: string | null;
  version_id: string | null;
  version_no: number | null;
  filename: string | null;
  mime_type: string | null;
  size_bytes: number | null;
}

interface Submission {
  id: string;
  quotation_version_id: string | null;
  documents: SubmittedDocument[];
  note: string | null;
  submitted_by: string | null;
  submitted_at: string;
}

function useSubmission(tenderId: string) {
  return useQuery({
    queryKey: ['tender', tenderId, 'submission'],
    queryFn: async () => (await unwrap(supabase.from('tender_submissions').select('*').eq('tender_id', tenderId).maybeSingle())) as Submission | null,
  });
}

/** Read-only record of the submitted bid: when, by whom, the quotation and the exact document versions. */
export function SubmittedTab({ tender: t }: TabProps) {
  const { can } = useAuth();
  const profiles = useProfiles();
  const submission = useSubmission(t.id);
  const quote = useFinalQuote(t.id, can('estimation', 'read'));
  const docs = useTenderDocuments(t.id, { module: 'documents' });
  const [preview, setPreview] = React.useState<{ doc: TenderDocument; versionId: string } | null>(null);

  if (submission.isLoading) return <LoadingState />;
  if (submission.error) return <ErrorState error={submission.error} onRetry={() => submission.refetch()} />;
  const s = submission.data;
  if (!s) return <EmptyState title="No submission recorded" />;
  const accepted = s.documents.filter((d) => d.status === 'ACCEPTED');

  function openPreview(d: SubmittedDocument) {
    if (!d.version_id) return;
    const versionId = d.version_id;
    // Word, Excel, CSV and ZIP open in the full-page viewer in a new tab; PDFs and images in the dialog.
    if (!canPreview(d.mime_type)) return openFileInNewTab(versionId);
    const doc = docs.data?.find((x) => x.id === d.document_id);
    if (doc) setPreview({ doc, versionId });
    else openFileInNewTab(versionId);
  }

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-center gap-4 px-5 py-5">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-accent-soft"><CheckCircle2 className="h-6 w-6 text-accent-strong" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold">Submitted</p>
          <p className="text-[13px] text-muted">
            On {fmtDateTime(s.submitted_at)}{s.submitted_by ? ` by ${profileName(profiles.data, s.submitted_by)}` : ''}
            {s.note ? ` · “${s.note}”` : ''}
          </p>
        </div>
        <dl className="flex flex-wrap gap-8 text-sm">
          {quote.data && (
            <div>
              <dt className="text-xs text-muted">Quotation v{quote.data.version_no}</dt>
              <dd className="mt-0.5 font-medium tabular">{fmtMoney(quote.data.quoted_price, t.currency)} <span className="text-xs font-normal text-muted">excl. tax</span></dd>
            </div>
          )}
          <div><dt className="text-xs text-muted">Documents</dt><dd className="mt-0.5 font-medium">{accepted.length} submitted</dd></div>
        </dl>
      </Card>

      <Card>
        <CardHeader title="What was submitted" description="The accepted version of each checklist document at the time of submission." />
        {s.documents.length === 0 ? <EmptyState title="No checklist items" /> : (
          <Table>
            <thead><tr><Th>Item</Th><Th>Category</Th><Th>File submitted</Th><Th className="w-24" /></tr></thead>
            <tbody>
              {s.documents.map((d) => (
                <tr key={d.item_id}>
                  <Td>
                    <div className="font-medium">{d.title}</div>
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {d.is_mandatory ? <Badge dot={false}>Mandatory</Badge> : <Badge dot={false}>Optional</Badge>}
                      {d.clause_ref && <Badge dot={false}>Clause {d.clause_ref}</Badge>}
                    </div>
                  </Td>
                  <Td>{docCategoryLabel(d.category)}</Td>
                  <Td className="text-[13px]">
                    {d.status === 'ACCEPTED' && d.filename
                      ? <>{d.filename}<div className="text-xs text-muted">v{d.version_no}{d.size_bytes ? ` · ${fileSize(d.size_bytes)}` : ''}</div></>
                      : <span className="text-muted">Not applicable{d.na_reason ? `: ${d.na_reason}` : ''}</span>}
                  </Td>
                  <Td>
                    {d.version_id && (
                      <div className="flex justify-end gap-1">
                        <Button size="icon" variant="ghost" aria-label={`Preview ${d.title}`} onClick={() => openPreview(d)}><Eye className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" aria-label={`Download ${d.title}`} onClick={() => downloadFile(d.version_id!).catch((e) => toast.error(errorMessage(e)))}>
                          <Download className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {preview && <DocumentPreviewDialog doc={preview.doc} initialVersionId={preview.versionId} highlightVersionId={preview.versionId} highlightLabel="Submitted" onClose={() => setPreview(null)} />}
    </div>
  );
}
