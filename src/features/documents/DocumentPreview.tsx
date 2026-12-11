import * as React from 'react';
import { Download, ExternalLink, FileText } from 'lucide-react';
import { canPreview, downloadFile, openFileInNewTab, useFileUrl } from '@/lib/fileService';
import { fmtDateTime } from '@/lib/dates';
import { useAction } from '@/lib/useAction';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-controls';
import { Badge, Dialog } from '@/components/ui/layout';
import { ErrorState, LoadingState } from '@/components/common';
import { useProfiles, profileName } from '@/features/users/api';
import type { DocumentVersion, TenderDocument } from '@/types/tender';

/** Uploaded versions of a document, newest first. */
export const uploadedVersions = (d: Pick<TenderDocument, 'document_versions'>) =>
  (d.document_versions ?? []).filter((v) => v.upload_status === 'UPLOADED').sort((a, b) => b.version_no - a.version_no);

export const fileSize = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * Open a document's version for viewing: PDFs and images in the preview dialog (via `showDialog`), everything else
 * (Word, Excel, CSV, ZIP) in the file viewer in a new tab. Without `versionId` the latest version is used.
 */
export function openDocument(doc: TenderDocument, versionId: string | null | undefined, showDialog: () => void): void {
  const versions = uploadedVersions(doc);
  const v = versions.find((x) => x.id === versionId) ?? versions.find((x) => x.id === doc.current_version_id) ?? versions[0];
  if (v && !canPreview(v.mime_type)) {
    openFileInNewTab(v.id);
    return;
  }
  showDialog();
}

/**
 * Preview one document. PDFs and images show in the dialog; other types (Word, Excel, ZIP, CSV) open in the file
 * viewer in a new tab, which renders them in the browser (the private file is never sent to a third-party viewer).
 * `highlightVersionId` marks a version, e.g. the one accepted on the checklist.
 */
export function DocumentPreviewDialog({ doc, initialVersionId, highlightVersionId, highlightLabel = 'Accepted', onClose }: {
  doc: TenderDocument;
  initialVersionId?: string | null;
  highlightVersionId?: string | null;
  highlightLabel?: string;
  onClose: () => void;
}) {
  const profiles = useProfiles();
  const versions = uploadedVersions(doc);
  const [versionId, setVersionId] = React.useState<string | undefined>(
    () => versions.find((v) => v.id === initialVersionId)?.id ?? versions.find((v) => v.id === doc.current_version_id)?.id ?? versions[0]?.id,
  );
  const version = versions.find((v) => v.id === versionId);
  const download = useAction((id: string) => downloadFile(id));

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={doc.title}
      description={version ? `${version.original_filename} · ${fileSize(version.size_bytes)} · uploaded ${fmtDateTime(version.uploaded_at)} by ${profileName(profiles.data, version.uploaded_by)}` : undefined}
      xl
      footer={<>
        <Button variant="outline" onClick={onClose}>Close</Button>
        {version && <Button variant="outline" onClick={() => openFileInNewTab(version.id)}><ExternalLink className="h-4 w-4" /> Open in new tab</Button>}
        {version && <Button loading={download.isPending} onClick={() => download.mutate(version.id)}><Download className="h-4 w-4" /> Download</Button>}
      </>}
    >
      {versions.length === 0 ? (
        <p className="text-sm text-muted">No uploaded file yet.</p>
      ) : (
        <div className="space-y-3">
          {versions.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                className="w-auto min-w-64"
                aria-label="Version"
                value={versionId}
                onValueChange={setVersionId}
                options={versions.map((v) => ({
                  value: v.id,
                  label: `v${v.version_no} · ${v.original_filename}${v.id === doc.current_version_id ? ' (latest)' : ''}${v.id === highlightVersionId ? ` (${highlightLabel.toLowerCase()})` : ''}`,
                }))}
              />
              {version && version.id === highlightVersionId && <Badge tone="success">{highlightLabel}</Badge>}
            </div>
          )}
          {version && <FileViewer key={version.id} version={version} />}
        </div>
      )}
    </Dialog>
  );
}

function FileViewer({ version }: { version: DocumentVersion }) {
  const previewable = canPreview(version.mime_type);
  const file = useFileUrl(previewable ? version.id : null);

  if (!previewable) {
    return (
      <div className="grid place-items-center gap-2 rounded-md border border-dashed border-border-strong bg-sunken px-6 py-14 text-center">
        <FileText className="h-8 w-8 text-muted" aria-hidden />
        <p className="text-sm font-medium">This file opens in a new tab</p>
        <p className="text-[13px] text-muted">Word, Excel, CSV and ZIP files are shown in the full-page viewer.</p>
        <Button className="mt-2" onClick={() => openFileInNewTab(version.id)}><ExternalLink className="h-4 w-4" /> Open in new tab</Button>
      </div>
    );
  }
  if (file.isLoading) return <LoadingState rows={6} />;
  if (file.error || !file.url) return <ErrorState error={file.error ?? 'Preview unavailable'} />;
  if (version.mime_type === 'application/pdf') {
    // No sandbox attribute: Chrome refuses to render PDFs in a sandboxed frame. The file comes from the storage origin
    // (not the app's), is checked to be a real PDF on upload, and the browser's PDF viewer isolates it.
    return <iframe title={version.original_filename} src={file.url} className="h-[70vh] w-full rounded-md border border-border bg-sunken" />;
  }
  return (
    <div className="grid max-h-[70vh] place-items-center overflow-auto rounded-md border border-border bg-sunken p-2">
      <img src={file.url} alt={version.original_filename} className="max-h-[68vh] max-w-full object-contain" />
    </div>
  );
}
