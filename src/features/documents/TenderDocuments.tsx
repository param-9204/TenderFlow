import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FileText, Paperclip, Plus, Trash2, X } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { rpc } from '@/lib/supabase';
import { ALLOWED_MIME, MAX_FILE_MB, uploadFile, validateFile } from '@/lib/fileService';
import { canEditStage } from '@/lib/workflow';
import { errorMessage } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { Dialog } from '@/components/ui/layout';
import { tenderKeys, useTenderDocuments } from '@/features/tenders/api';
import { checklistKeys } from './api';
import type { Tender, TenderDocument } from '@/types/tender';
import { DocumentPreviewDialog, fileSize, openDocument, uploadedVersions } from './DocumentPreview';

/** Documents received with the tender (notice, RFP, BOQ, corrigenda) are stored under this category. */
export const TENDER_DOC_CATEGORY = 'SOURCE';
const MAX_FILES_PER_PICK = 20;

export function useSourceDocuments(tenderId: string | undefined) {
  return useTenderDocuments(tenderId, { module: 'documents', category: TENDER_DOC_CATEGORY });
}

/** Uploads one at a time (each file is hashed in the browser; parallel hashing of large files stalls the tab). */
export async function uploadTenderDocuments(tenderId: string, files: File[]): Promise<{ uploaded: number; failed: { name: string; error: string }[] }> {
  let uploaded = 0;
  const failed: { name: string; error: string }[] = [];
  for (const file of files) {
    try {
      await uploadFile(file, { tenderId, moduleKey: 'documents', category: TENDER_DOC_CATEGORY, title: file.name });
      uploaded += 1;
    } catch (e) {
      failed.push({ name: file.name, error: errorMessage(e) });
    }
  }
  return { uploaded, failed };
}

/** Rejected files are reported once; valid ones are returned. Duplicates (same name and size) are skipped. */
export function acceptFiles(picked: FileList | null, existing: File[]): File[] {
  const list = Array.from(picked ?? []);
  if (list.length > MAX_FILES_PER_PICK) toast.error(`Up to ${MAX_FILES_PER_PICK} files at a time`);
  const ok: File[] = [];
  for (const f of list.slice(0, MAX_FILES_PER_PICK)) {
    const err = validateFile(f);
    if (err) toast.error(`${f.name}: ${err}`);
    else if (![...existing, ...ok].some((x) => x.name === f.name && x.size === f.size)) ok.push(f);
  }
  return ok;
}

export function FilePickButton({ label, busy, onPick }: { label: string; busy?: boolean; onPick: (files: FileList | null) => void }) {
  const ref = React.useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        multiple
        hidden
        accept={ALLOWED_MIME.join(',')}
        onChange={(e) => {
          onPick(e.target.files);
          e.target.value = '';
        }}
      />
      <Button type="button" variant="outline" size="sm" loading={busy} onClick={() => ref.current?.click()}>
        <Plus className="h-4 w-4" /> {label}
      </Button>
    </>
  );
}

export const HINT = `PDF, Word, Excel, images, CSV or ZIP, up to ${MAX_FILE_MB} MB each. Stored privately.`;

/**
 * Preview of a file picked on this computer and not uploaded yet. Read from a local object URL, so nothing leaves the
 * browser. PDFs and images show; other types (Word, Excel, ZIP, CSV) cannot be rendered by the browser.
 */
function LocalFilePreviewDialog({ file, onClose }: { file: File; onClose: () => void }) {
  const [url, setUrl] = React.useState<string>();
  React.useEffect(() => {
    // Created and revoked in the same effect so a StrictMode re-run never leaves the preview on a revoked URL.
    const u = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing from an external browser resource
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const isPdf = file.type === 'application/pdf';
  const isImage = file.type === 'image/png' || file.type === 'image/jpeg';

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={file.name} description={`${fileSize(file.size)} · not uploaded yet`} xl
      footer={<Button type="button" variant="outline" onClick={onClose}>Close</Button>}>
      {!url ? null : isPdf ? (
        <iframe title={file.name} src={url} className="h-[70vh] w-full rounded-md border border-border bg-sunken" />
      ) : isImage ? (
        <div className="grid max-h-[70vh] place-items-center overflow-auto rounded-md border border-border bg-sunken p-2">
          <img src={url} alt={file.name} className="max-h-[68vh] max-w-full object-contain" />
        </div>
      ) : (
        <div className="grid place-items-center gap-2 rounded-md border border-dashed border-border-strong bg-sunken px-6 py-14 text-center">
          <FileText className="h-8 w-8 text-muted" aria-hidden />
          <p className="text-sm font-medium">No preview for this file type</p>
          <p className="text-[13px] text-muted">The browser can show PDFs and images. Open this file in Word, Excel or another app.</p>
        </div>
      )}
    </Dialog>
  );
}

/** New tender: files are queued here and uploaded right after the tender is created. */
export function PendingTenderFiles({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const [preview, setPreview] = React.useState<File | null>(null);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-muted">{HINT}</p>
        <FilePickButton label="Add files" onPick={(picked) => onChange([...files, ...acceptFiles(picked, files)])} />
      </div>
      {files.length === 0 ? (
        <p className="rounded-md border border-dashed border-border-strong px-4 py-6 text-center text-[13px] text-muted">No files added. Add the tender notice, RFP, BOQ or any corrigendum.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {files.map((f, i) => (
            <li key={`${f.name}-${f.size}`} className="flex items-center gap-3 px-3 py-2 text-sm">
              <Paperclip className="h-4 w-4 shrink-0 text-muted" aria-hidden />
              <button
                type="button"
                className="min-w-0 flex-1 truncate text-left hover:underline hover:decoration-accent hover:decoration-2 hover:underline-offset-4"
                title={`Preview ${f.name}`}
                onClick={() => setPreview(f)}
              >
                {f.name}
              </button>
              <span className="text-xs text-muted tabular">{fileSize(f.size)}</span>
              <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}>
                <X className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {preview && <LocalFilePreviewDialog file={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

/** Existing tender: upload more files and remove ones added by mistake. */
export function TenderDocumentsManager({ tender: t }: { tender: Tender }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const docs = useSourceDocuments(t.id);
  const confirm = useConfirm();
  const [busy, setBusy] = React.useState(false);
  const [preview, setPreview] = React.useState<TenderDocument | null>(null);
  const editable = can('documents', 'create') && canEditStage(t, 'documents');
  const canRemove = can('documents', 'delete') && canEditStage(t, 'documents');
  const refreshDocs = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: tenderKeys.documentsBase(t.id) }),
      qc.invalidateQueries({ queryKey: checklistKeys.all(t.id) }),
      qc.invalidateQueries({ queryKey: tenderKeys.lists }),
    ]);

  async function onPick(picked: FileList | null) {
    const files = acceptFiles(picked, []);
    if (!files.length) return;
    setBusy(true);
    try {
      const r = await uploadTenderDocuments(t.id, files);
      if (r.uploaded) toast.success(`${r.uploaded} file(s) uploaded`);
      for (const f of r.failed) toast.error(`${f.name}: ${f.error}`);
    } finally {
      await refreshDocs();
      setBusy(false);
    }
  }

  async function remove(d: TenderDocument) {
    if (!(await confirm({ title: 'Remove document?', description: `“${d.title}” will be removed from this tender. Its upload history is kept in the audit log.`, confirmLabel: 'Remove', tone: 'danger' }))) return;
    try {
      await rpc('archive_document', { p_document_id: d.id, p_reason: 'Removed from tender documents' });
      await refreshDocs();
      toast.success('Document removed');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const rows = (docs.data ?? []).filter((d) => d.current_version_id);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-muted">{HINT}</p>
        {editable && <FilePickButton label="Upload files" busy={busy} onPick={onPick} />}
      </div>
      {docs.isLoading ? <p className="text-[13px] text-muted">Loading…</p> : rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-border-strong px-4 py-6 text-center text-[13px] text-muted">No tender documents uploaded.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {rows.map((d) => {
            const v = uploadedVersions(d)[0];
            return (
              <li key={d.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <FileText className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline hover:decoration-accent hover:decoration-2 hover:underline-offset-4" onClick={() => openDocument(d, null, () => setPreview(d))}>
                  {d.title}
                </button>
                {v && <span className="text-xs text-muted tabular">{fileSize(v.size_bytes)}</span>}
                {canRemove && (
                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-danger-ink" aria-label={`Remove ${d.title}`} onClick={() => remove(d)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {preview && <DocumentPreviewDialog doc={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

/** Tender header: the documents received with the tender. Click one to preview it. */
export function TenderDocumentsStrip({ tenderId }: { tenderId: string }) {
  const docs = useSourceDocuments(tenderId);
  const [preview, setPreview] = React.useState<TenderDocument | null>(null);
  const rows = (docs.data ?? []).filter((d) => d.current_version_id);
  if (docs.isLoading || docs.error) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted">Tender documents</span>
      {rows.length === 0 && <span className="text-[13px] text-muted">None uploaded</span>}
      {rows.map((d) => (
        <button
          key={d.id}
          type="button"
          onClick={() => openDocument(d, null, () => setPreview(d))}
          className="inline-flex max-w-64 items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-[13px] hover:border-accent hover:bg-accent-soft"
          title={`Preview ${d.title}`}
        >
          <FileText className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
          <span className="truncate">{d.title}</span>
        </button>
      ))}
      {preview && <DocumentPreviewDialog doc={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}
