'use client';
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { FileUploader } from '../FileUploader';
import { usePdfPagePicker } from '../PdfPagePicker';
import { QcHostedDialogScope } from '../ui/v2/QcHostedDialog';
import { QcButton } from '../ui/v2/QcButton';
import { createClient } from '@/app/lib/supabase/client';
import type { MintUploadResult } from '@/app/lib/files/signed-upload-types';
import type { IntakeView } from '@/app/lib/intelligence/quantities/pilot-intake';
import { MAX_SOURCE_BYTES } from '@/app/lib/intelligence/contracts/evidence';
import {
  parsePendingUpload,
  recoveryStorageKey,
  type UploadKind as Kind,
  type PendingUpload,
} from '@/app/lib/intelligence/quantities/pilot-recovery';

type Props = {
  initial: IntakeView;
  reviewReady: boolean;
  mint: (kind: Kind, name: string, size: number) => Promise<MintUploadResult>;
  finalize: (
    kind: Kind,
    name: string,
    path: string,
    size: number,
    sha256: string,
  ) => Promise<{ id: string; sha256: string }>;
  openOriginal: (
    id: string,
  ) => Promise<{ url: string; name: string; size: number; sha256: string }>;
  children?: ReactNode;
};
const hashBytes = async (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
/** Native upload, recoverable registration and original-file verification only.
 * No fabricated scan, provider dispatch, takeoff save or price write. */
export function PilotJobIntake({
  initial,
  reviewReady,
  mint,
  finalize,
  openOriginal,
  children,
}: Props) {
  const router = useRouter(),
    busyRef = useRef(false),
    pendingRef = useRef<PendingUpload | null>(null);
  const [busy, setBusy] = useState(false),
    [retry, setRetry] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [selected, setSelected] = useState<string | null>(null);
  const [restored, setRestored] = useState(false),
    [refreshing, startRefresh] = useTransition();
  const [confirmed, setConfirmed] = useState<{ kind: Kind; id: string } | null>(null);
  const [phase, setPhase] = useState(''),
    [holdReview, setHoldReview] = useState(false);
  const storageKey = initial.recoveryScope ? recoveryStorageKey(initial.recoveryScope) : null;
  const picker = usePdfPagePicker({ suggestRoofPages: true });
  const refresh = () => startRefresh(() => router.refresh());
  const savePending = (p: PendingUpload | null) => {
    pendingRef.current = p;
    setRetry(!!p);
    if (storageKey)
      try {
        if (p) sessionStorage.setItem(storageKey, JSON.stringify(p));
        else sessionStorage.removeItem(storageKey);
      } catch {
        /* storage-disabled browser still supports in-memory retry */
      }
  };
  useEffect(() => {
    let p: PendingUpload | null = null;
    if (storageKey)
      try {
        p = parsePendingUpload(sessionStorage.getItem(storageKey));
        if (!p) sessionStorage.removeItem(storageKey);
      } catch {
        /* in-memory only */
      }
    pendingRef.current = p;
    setRetry(!!p);
    if (p)
      setError(
        'A previous upload was interrupted. Retry its registration before uploading another file.',
      );
    setRestored(true);
  }, [storageKey]);
  const confirmedVisible =
    confirmed === null ||
    (confirmed.kind === 'plan'
      ? initial.hasPlan
      : initial.originals.some((f) => f.id === confirmed.id));
  const finish = async () => {
    const p = pendingRef.current;
    if (!p) throw Error('No upload to finish.');
    setPhase('Verifying and registering file…');
    const saved = await finalize(p.kind, p.name, p.path, p.size, p.sha256);
    if (saved.sha256 !== p.sha256) throw Error('Uploaded file identity changed');
    savePending(null);
    setConfirmed({ kind: p.kind, id: saved.id });
    if (p.kind === 'original') setSelected(saved.id);
    setNotice(
      p.kind === 'original'
        ? 'Original PDF attached. Choose its roof plan page below.'
        : 'Plan image attached. Original PDF retained separately.',
    );
    setHoldReview(false);
    refresh();
  };
  const upload = async (kind: Kind, file: File) => {
    if (file.size < 1 || file.size > MAX_SOURCE_BYTES) throw Error('File size');
    setPhase('Checking selected file…');
    const sha256 = await hashBytes(await file.arrayBuffer());
    const result = await mint(kind, file.name, file.size);
    if (!result.ok) {
      setError(
        result.code === 'storage_quota_exceeded'
          ? 'Storage allowance reached. Ask your test operator to check the allowance.'
          : result.code === 'attachment_limit_reached'
            ? 'Attachment limit reached. Check the saved files.'
            : 'Upload could not start. Check access and file size.',
      );
      return;
    }
    // Persist the retry identity BEFORE transfer: a lost response might mean
    // the bytes did arrive. Retry registration, never mint another object blindly.
    const p: PendingUpload = {
      version: 1,
      kind,
      name: file.name,
      path: result.storagePath,
      size: file.size,
      sha256,
      startedAt: Date.now(),
    };
    savePending(p);
    setHoldReview(true);
    setPhase('Uploading file…');
    const { error: e } = await createClient()
      .storage.from(result.bucket)
      .uploadToSignedUrl(result.storagePath, result.token, file, {
        contentType: kind === 'original' ? 'application/pdf' : 'image/png',
      });
    if (e) throw Error('Upload did not finish');
    await finish();
  };
  const run = async (fn: () => Promise<void>, message: string) => {
    if (busyRef.current || refreshing) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch {
      setError(
        pendingRef.current
          ? 'Upload or registration is not confirmed. Retry registration first; if no file was saved, check the saved files and start over.'
          : message,
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
      setPhase('');
    }
  };
  const uploadOriginal = (file: File) =>
    run(async () => {
      if (pendingRef.current) throw Error('Pending upload');
      if (!/\.pdf$/i.test(file.name) || file.size <= 0 || file.size > MAX_SOURCE_BYTES)
        throw Error('PDF required');
      await upload('original', file);
    }, 'Could not attach the PDF. Check file size, storage allowance and access, then try again.');
  const choosePage = (fileId: string) =>
    run(async () => {
      if (pendingRef.current) throw Error('Pending upload');
      setPhase('Opening verified original…');
      const source = await openOriginal(fileId);
      const response = await fetch(source.url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw Error('Original unavailable');
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength !== source.size || (await hashBytes(bytes)) !== source.sha256)
        throw Error('Original changed');
      setPhase('Choose a plan page…');
      const page = await picker.convertIfNeeded(
        new File([bytes], source.name, { type: 'application/pdf' }),
      );
      if (!page) {
        setNotice('Page selection cancelled. Your original PDF remains attached.');
        return;
      }
      await upload('plan', page);
    }, 'Could not prepare the plan page. The original PDF is still attached. Try another page or ask the pilot operator to check the document.');
  const chosen =
    initial.originals.find((f) => f.id === selected)?.id ?? initial.originals[0]?.id ?? '';
  const locked = !restored || busy || retry || refreshing || !confirmedVisible;
  const showReview = !locked && !holdReview && !initial.problem;
  return (
    <>
      <section
        aria-label="Intelligence test job setup"
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
        aria-busy={busy || refreshing}
      >
        <div>
          <h2 className="text-lg font-semibold">Start with your drawings</h2>
          <p className="text-sm text-slate-600">
            Your original PDF stays private and unchanged. Select the roof plan page for measurement
            preparation.
          </p>
        </div>
        <ol className="grid gap-2 sm:grid-cols-3 text-sm" aria-label="Job progress">
          <li className="rounded-lg border p-3">
            <strong>1. Drawings</strong>
            <p>{initial.originals.length ? 'Original attached' : 'Upload original PDF'}</p>
          </li>
          <li className="rounded-lg border p-3">
            <strong>2. Measure</strong>
            <p>
              {initial.hasPlan
                ? 'Plan attached — measurements not confirmed'
                : 'Select a plan page'}
            </p>
          </li>
          <li className="rounded-lg border p-3">
            <strong>3. Verify & calculate</strong>
            <p>
              {reviewReady && showReview
                ? 'Review available — acceptance required'
                : 'Waiting for current reviewed scan evidence'}
            </p>
          </li>
        </ol>
        {initial.problem && (
          <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
            {initial.problem}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
          >
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}
        {(busy || refreshing) && (
          <p role="status" className="text-sm">
            {phase || 'Checking saved job…'}
          </p>
        )}
        {!confirmedVisible && !refreshing && (
          <p role="status" className="text-sm">
            Registration confirmed, but the saved file is not yet visible. Refresh job progress
            before continuing.{' '}
            <QcButton
              variant="secondary"
              onClick={() => {
                setConfirmed(null);
                refresh();
              }}
            >
              Check current saved files
            </QcButton>
          </p>
        )}
        {retry && (
          <div className="flex flex-wrap gap-2">
            <QcButton
              variant="primary"
              disabled={busy || refreshing}
              onClick={() => void run(finish, 'Could not register the existing upload.')}
            >
              Retry file registration
            </QcButton>
            <QcButton
              variant="secondary"
              disabled={busy || refreshing}
              onClick={() => {
                savePending(null);
                setHoldReview(false);
                setError(
                  'Registration not confirmed. Refreshing the saved files; nothing will be deleted.',
                );
                refresh();
              }}
            >
              Check saved files and start over
            </QcButton>
          </div>
        )}
        {!initial.problem && !locked && (
          <FileUploader
            appearance="v2"
            accept="application/pdf,.pdf"
            maxSize={MAX_SOURCE_BYTES}
            onUpload={uploadOriginal}
            label={initial.originals.length ? 'Add another original PDF' : 'Upload original PDF'}
            description="PDF, up to 50 MB per file"
          />
        )}
        {initial.originals.length > 0 && (
          <div className="space-y-2">
            <label htmlFor="pilot-original" className="block text-sm font-medium">
              Original document
            </label>
            <select
              id="pilot-original"
              className="w-full rounded-lg border p-2"
              disabled={locked}
              value={chosen}
              onChange={(e) => setSelected(e.target.value)}
            >
              {initial.originals.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({(f.size / 1048576).toFixed(1)} MB)
                </option>
              ))}
            </select>
            {!initial.hasPlan && (
              <QcButton
                variant="primary"
                disabled={locked || !chosen || !!initial.problem}
                onClick={() => void choosePage(chosen)}
              >
                Choose roof plan page
              </QcButton>
            )}
          </div>
        )}
        {initial.hasPlan && (
          <div className="space-y-2">
            <p className="text-sm">
              A native plan already exists. It will not be overwritten here. Its equivalence to the
              original PDF still needs verification.
            </p>
            <p className="rounded-lg bg-amber-50 p-3 text-sm">
              {reviewReady && showReview
                ? 'Reviewed evidence is available below.'
                : 'Plan prepared. Independent measurement acquisition is not enabled in this candidate. The integration operator must qualify the measurement-only bridge before the end-to-end trial.'}
            </p>
          </div>
        )}
        <QcButton
          variant="secondary"
          disabled={busy || retry || refreshing}
          onClick={() => {
            setHoldReview(false);
            refresh();
          }}
        >
          Refresh job progress
        </QcButton>
        <QcHostedDialogScope enabled>{picker.modal}</QcHostedDialogScope>
      </section>
      {showReview ? (
        children
      ) : (
        <section aria-label="Measurement review held" className="rounded-xl border p-4 text-sm">
          Review details are held until document registration and current job checks finish.
        </section>
      )}
    </>
  );
}
