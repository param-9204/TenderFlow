import * as React from 'react';
import { toast } from 'sonner';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { uploadFile, validateFile, type UploadTarget, ALLOWED_MIME } from '@/lib/fileService';
import { errorMessage } from '@/lib/utils';

/** Picks a file, uploads it to S3/MinIO via presigned URL, and calls onDone only after server finalization succeeds. */
export function UploadButton({ target, label = 'Upload', onDone, size = 'sm', variant = 'outline' }: {
  target: UploadTarget;
  label?: string;
  onDone?: (r: { versionId: string; documentId: string }) => void;
  size?: 'sm' | 'md';
  variant?: 'outline' | 'default';
}) {
  const ref = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateFile(file);
    if (err) return toast.error(err);
    setBusy(true);
    try {
      const r = await uploadFile(file, target);
      toast.success(`${file.name} uploaded`);
      onDone?.(r);
    } catch (e2) {
      toast.error(errorMessage(e2));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input ref={ref} type="file" hidden accept={ALLOWED_MIME.join(',')} onChange={onChange} />
      <Button size={size} variant={variant} loading={busy} onClick={() => ref.current?.click()}>
        <Upload className="h-4 w-4" /> {label}
      </Button>
    </>
  );
}
