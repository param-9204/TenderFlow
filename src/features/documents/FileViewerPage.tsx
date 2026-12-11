import * as React from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, FileArchive, FileText, Folder } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { downloadFile, fetchFileBlob, useFileUrl } from '@/lib/fileService';
import { fmtDateTime } from '@/lib/dates';
import { useAction } from '@/lib/useAction';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/common';
import { useProfiles, profileName } from '@/features/users/api';
import { fileSize } from './DocumentPreview';
import { fixVmlShapes, prepareDocx } from './docxFixups';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Rows and columns shown per sheet. Bigger sheets are cut here, with a note to download the full file. */
const MAX_ROWS = 1000;
const MAX_COLS = 100;
const MAX_ZIP_ENTRIES = 2000;

type Kind = 'pdf' | 'image' | 'docx' | 'sheet' | 'csv' | 'zip' | 'unsupported';

const KIND_BY_MIME: Record<string, Kind> = {
  'application/pdf': 'pdf',
  'image/png': 'image',
  'image/jpeg': 'image',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'sheet',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'sheet',
  'text/csv': 'csv',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
};
const kindOf = (mime: string) => KIND_BY_MIME[mime] ?? 'unsupported';

interface VersionMeta {
  id: string;
  version_no: number;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  uploaded_at: string | null;
  uploaded_by: string;
  upload_status: string;
  documents: { title: string } | null;
}

/**
 * Full-page viewer for one document version, opened in a new tab. Everything renders in the browser from the private
 * file: Word (.docx) as pages, Excel and CSV as tables, ZIP as a file list, PDFs and images natively. Old Word (.doc)
 * has no in-browser renderer and is offered as a download.
 */
export function FileViewerPage() {
  const { versionId = '' } = useParams();
  const valid = UUID_RE.test(versionId);
  const profiles = useProfiles();
  const download = useAction((id: string) => downloadFile(id));
  const meta = useQuery({
    queryKey: ['file-viewer-meta', versionId],
    enabled: valid,
    queryFn: async () =>
      (await unwrap(
        supabase
          .from('document_versions')
          .select('id, version_no, original_filename, mime_type, size_bytes, uploaded_at, uploaded_by, upload_status, documents!document_versions_document_id_fkey(title)')
          .eq('id', versionId)
          .maybeSingle(),
      )) as VersionMeta | null,
  });
  const v = meta.data;

  React.useEffect(() => {
    if (v) document.title = `${v.original_filename} · TenderFlow`;
  }, [v]);

  if (!valid) return <Shell><ErrorState error="This file link is not valid." /></Shell>;
  if (meta.isLoading) return <Shell><LoadingState rows={8} /></Shell>;
  if (meta.error) return <Shell><ErrorState error={meta.error} onRetry={() => meta.refetch()} /></Shell>;
  if (!v || v.upload_status !== 'UPLOADED') return <Shell><ErrorState error="File not found, or you do not have access to it." /></Shell>;

  const kind = kindOf(v.mime_type);
  return (
    <div className="flex h-dvh flex-col bg-bg">
      <header className="flex flex-wrap items-center gap-3 border-b border-border bg-surface px-5 py-3">
        <FileText className="h-5 w-5 shrink-0 text-muted" aria-hidden />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15px] font-semibold" title={v.documents?.title ?? v.original_filename}>{v.documents?.title ?? v.original_filename}</h1>
          <p className="truncate text-xs text-muted">
            {v.original_filename} · v{v.version_no} · {fileSize(v.size_bytes)}
            {v.uploaded_at && ` · uploaded ${fmtDateTime(v.uploaded_at)} by ${profileName(profiles.data, v.uploaded_by)}`}
          </p>
        </div>
        <Button loading={download.isPending} onClick={() => download.mutate(v.id)}><Download className="h-4 w-4" /> Download</Button>
      </header>
      <main className="min-h-0 flex-1 overflow-auto">
        <Viewer kind={kind} versionId={v.id} filename={v.original_filename} onDownload={() => download.mutate(v.id)} />
      </main>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-3xl p-6">{children}</div>;
}

function Viewer({ kind, versionId, filename, onDownload }: { kind: Kind; versionId: string; filename: string; onDownload: () => void }) {
  switch (kind) {
    case 'pdf':
    case 'image':
      return <NativeViewer kind={kind} versionId={versionId} filename={filename} />;
    case 'docx':
    case 'sheet':
    case 'csv':
    case 'zip':
      return <BlobViewer kind={kind} versionId={versionId} onDownload={onDownload} />;
    default:
      return <NoPreview onDownload={onDownload} message="Older Word (.doc) files can’t be shown in the browser." />;
  }
}

function NoPreview({ message, onDownload }: { message: string; onDownload: () => void }) {
  return (
    <div className="mx-auto mt-16 grid max-w-md place-items-center gap-2 rounded-md border border-dashed border-border-strong bg-surface px-6 py-14 text-center">
      <FileText className="h-8 w-8 text-muted" aria-hidden />
      <p className="text-sm font-medium">{message}</p>
      <p className="text-[13px] text-muted">Download it to open in Word, Excel or another app.</p>
      <Button className="mt-2" onClick={onDownload}><Download className="h-4 w-4" /> Download</Button>
    </div>
  );
}

function NativeViewer({ kind, versionId, filename }: { kind: 'pdf' | 'image'; versionId: string; filename: string }) {
  const file = useFileUrl(versionId);
  if (file.isLoading) return <div className="p-6"><LoadingState rows={8} /></div>;
  if (file.error || !file.url) return <div className="p-6"><ErrorState error={file.error ?? 'Preview unavailable'} /></div>;
  if (kind === 'pdf') {
    // Same reasoning as the preview dialog: Chrome won't render PDFs in a sandboxed frame; the browser's PDF viewer isolates it.
    return <iframe title={filename} src={file.url} className="block h-full w-full border-0" />;
  }
  return (
    <div className="grid min-h-full place-items-center p-4">
      <img src={file.url} alt={filename} className="max-w-full object-contain" />
    </div>
  );
}

/** Loads the bytes once (the signed link is short-lived), then hands them to the renderer for the type. */
function BlobViewer({ kind, versionId, onDownload }: { kind: 'docx' | 'sheet' | 'csv' | 'zip'; versionId: string; onDownload: () => void }) {
  const blob = useQuery({
    queryKey: ['file-blob', versionId],
    queryFn: () => fetchFileBlob(versionId),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  if (blob.isLoading) return <div className="p-6"><LoadingState rows={8} /></div>;
  if (blob.error || !blob.data) return <div className="p-6"><ErrorState error={blob.error ?? 'Could not load the file'} onRetry={() => blob.refetch()} /></div>;
  if (kind === 'docx') return <DocxView blob={blob.data} onDownload={onDownload} />;
  if (kind === 'zip') return <ZipView versionId={versionId} blob={blob.data} onDownload={onDownload} />;
  return <SheetView versionId={versionId} blob={blob.data} csv={kind === 'csv'} onDownload={onDownload} />;
}

/** Keeps only http(s) and mailto links (opened in a new tab) and in-document anchors; strips anything else. */
function sanitizeLinks(root: HTMLElement) {
  root.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => {
    const href = a.getAttribute('href') ?? '';
    if (href.startsWith('#')) return;
    try {
      const url = new URL(href);
      if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:') {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        return;
      }
    } catch {
      // not an absolute URL
    }
    a.removeAttribute('href');
  });
}

function DocxView({ blob, onDownload }: { blob: Blob; onDownload: () => void }) {
  const body = React.useRef<HTMLDivElement>(null);
  const styles = React.useRef<HTMLDivElement>(null);
  const [state, setState] = React.useState<'loading' | 'ready' | 'error'>('loading');

  React.useEffect(() => {
    let cancelled = false;
    const bodyEl = body.current;
    const styleEl = styles.current;
    if (!bodyEl || !styleEl) return;
    setState('loading');
    (async () => {
      const [{ renderAsync }, { default: JSZip }] = await Promise.all([import('docx-preview'), import('jszip')]);
      // Page-anchored art and VML footer bands need corrections docx-preview doesn't make (see docxFixups).
      const prepared = await prepareDocx(blob, JSZip);
      if (cancelled) return;
      await renderAsync(prepared, bodyEl, styleEl, {
        className: 'docx',
        inWrapper: true,
        breakPages: true,
        ignoreLastRenderedPageBreak: true,
        renderHeaders: true,
        renderFooters: true,
        renderFootnotes: true,
        renderEndnotes: true,
        renderComments: false,
        // Embedded HTML chunks would render in an iframe: skip them.
        renderAltChunks: false,
        useBase64URL: true,
      });
      // docx-preview sizes VML shapes in an animation frame; let that run before the shapes are rebuilt. The timeout
      // covers a tab opened in the background, where animation frames wait until it is shown.
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
        setTimeout(resolve, 250);
      });
      if (cancelled) return;
      fixVmlShapes(bodyEl);
      sanitizeLinks(bodyEl);
      setState('ready');
    })().catch((e) => {
      console.error('docx render failed:', e);
      if (!cancelled) setState('error');
    });
    return () => {
      cancelled = true;
      bodyEl.innerHTML = '';
      styleEl.innerHTML = '';
    };
  }, [blob]);

  return (
    <>
      {state === 'loading' && <div className="p-6"><LoadingState rows={8} /></div>}
      {state === 'error' && <NoPreview onDownload={onDownload} message="This Word file couldn’t be shown in the browser." />}
      <div ref={styles} />
      <div ref={body} className={cn('[&_.docx-wrapper]:bg-sunken [&_.docx-wrapper]:py-6', state !== 'ready' && 'hidden')} />
    </>
  );
}

interface Sheet {
  name: string;
  rows: string[][];
  truncatedRows: boolean;
  truncatedCols: boolean;
}

function SheetView({ versionId, blob, csv, onDownload }: { versionId: string; blob: Blob; csv: boolean; onDownload: () => void }) {
  const parsed = useQuery({
    queryKey: ['file-sheet', versionId],
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    queryFn: async (): Promise<Sheet[]> => {
      const XLSX = await import('xlsx');
      // sheetRows caps parsing; the extra row tells us the sheet was longer.
      const opts = { sheetRows: MAX_ROWS + 1, cellDates: true } as const;
      const wb = csv ? XLSX.read(await blob.text(), { ...opts, type: 'string' }) : XLSX.read(await blob.arrayBuffer(), { ...opts, type: 'array' });
      return wb.SheetNames.map((name) => {
        const ws = wb.Sheets[name];
        const all = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '', blankrows: true });
        const truncatedRows = all.length > MAX_ROWS || !!ws['!fullref'] && ws['!fullref'] !== ws['!ref'];
        const width = all.reduce((m, r) => Math.max(m, r.length), 0);
        return {
          name,
          rows: all.slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS).map((c) => (c == null ? '' : String(c)))),
          truncatedRows,
          truncatedCols: width > MAX_COLS,
        };
      });
    },
  });
  const [active, setActive] = React.useState(0);

  if (parsed.isLoading) return <div className="p-6"><LoadingState rows={8} /></div>;
  if (parsed.error || !parsed.data) return <NoPreview onDownload={onDownload} message="This spreadsheet couldn’t be shown in the browser." />;
  const sheets = parsed.data;
  const sheet = sheets[Math.min(active, sheets.length - 1)];
  if (!sheet) return <NoPreview onDownload={onDownload} message="This spreadsheet has no sheets." />;
  const cols = sheet.rows.reduce((m, r) => Math.max(m, r.length), 0);

  return (
    <div className="flex h-full flex-col">
      {sheets.length > 1 && (
        <div role="tablist" aria-label="Sheets" className="flex shrink-0 gap-1 overflow-x-auto border-b border-border bg-surface px-3 pt-2">
          {sheets.map((s, i) => (
            <button
              key={s.name}
              type="button"
              role="tab"
              aria-selected={i === active}
              onClick={() => setActive(i)}
              className={cn('rounded-t-md border border-b-0 px-3 py-1.5 text-[13px] whitespace-nowrap', i === active ? 'border-border bg-bg font-medium' : 'border-transparent text-muted hover:text-ink')}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
      {(sheet.truncatedRows || sheet.truncatedCols) && (
        <p className="shrink-0 bg-sunken px-4 py-2 text-[13px] text-muted">
          Showing the first {sheet.truncatedRows ? `${MAX_ROWS.toLocaleString()} rows` : ''}{sheet.truncatedRows && sheet.truncatedCols ? ' and ' : ''}{sheet.truncatedCols ? `${MAX_COLS} columns` : ''}. Download the file to see all of it.
        </p>
      )}
      {sheet.rows.length === 0 ? (
        <p className="p-6 text-sm text-muted">This sheet is empty.</p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="border-separate border-spacing-0 text-[13px]">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className="sticky left-0 z-20 border-r border-b border-border bg-sunken px-2 py-1" />
                {Array.from({ length: cols }, (_, c) => (
                  <th key={c} className="border-r border-b border-border bg-sunken px-2 py-1 font-medium text-muted">{columnName(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((r, i) => (
                <tr key={i}>
                  <th scope="row" className="sticky left-0 border-r border-b border-border bg-sunken px-2 py-1 text-right font-medium text-muted tabular">{i + 1}</th>
                  {Array.from({ length: cols }, (_, c) => (
                    <td key={c} className="max-w-80 truncate border-r border-b border-border bg-surface px-2 py-1 whitespace-nowrap" title={r[c] || undefined}>{r[c] ?? ''}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** 0 → A, 25 → Z, 26 → AA. */
function columnName(i: number) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function ZipView({ versionId, blob, onDownload }: { versionId: string; blob: Blob; onDownload: () => void }) {
  const entries = useQuery({
    queryKey: ['file-zip', versionId],
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const { default: JSZip } = await import('jszip');
      // Reads only the archive's directory; nothing is extracted.
      const zip = await JSZip.loadAsync(blob);
      return Object.values(zip.files)
        .map((f) => ({ name: f.name, dir: f.dir, date: f.date }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
  });

  if (entries.isLoading) return <div className="p-6"><LoadingState rows={8} /></div>;
  if (entries.error || !entries.data) return <NoPreview onDownload={onDownload} message="This ZIP file couldn’t be read in the browser." />;
  const files = entries.data.filter((e) => !e.dir);
  const shown = entries.data.slice(0, MAX_ZIP_ENTRIES);

  return (
    <div className="mx-auto max-w-4xl p-6">
      <div className="rounded-md border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm">
          <FileArchive className="h-4 w-4 text-muted" aria-hidden />
          <span className="font-medium">{files.length} file{files.length === 1 ? '' : 's'} in this archive</span>
          <span className="text-xs text-muted">Download the ZIP to open them.</span>
        </div>
        {shown.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted">The archive is empty.</p>
        ) : (
          <ul className="divide-y divide-border">
            {shown.map((e) => (
              <li key={e.name} className="flex items-center gap-2 px-4 py-2 text-[13px]">
                {e.dir ? <Folder className="h-4 w-4 shrink-0 text-muted" aria-hidden /> : <FileText className="h-4 w-4 shrink-0 text-muted" aria-hidden />}
                <span className="min-w-0 flex-1 truncate font-mono" title={e.name}>{e.name}</span>
                {!e.dir && <span className="text-xs text-muted tabular whitespace-nowrap">{fmtDateTime(e.date.toISOString())}</span>}
              </li>
            ))}
          </ul>
        )}
        {entries.data.length > shown.length && (
          <p className="border-t border-border px-4 py-2 text-xs text-muted">Showing the first {MAX_ZIP_ENTRIES.toLocaleString()} of {entries.data.length.toLocaleString()} entries.</p>
        )}
      </div>
    </div>
  );
}
