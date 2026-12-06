'use client';
import { useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import type { ExportMode, ExportFormat } from '@/app/lib/downloads/tabular';
export function DataExport({
  endpoint,
  fields,
  disabled = false,
  pricing = true,
}: {
  endpoint: string;
  fields: Record<string, unknown>;
  disabled?: boolean;
  pricing?: boolean;
}) {
  const [mode, setMode] = useState<ExportMode>('quantities'),
    [format, setFormat] = useState<ExportFormat>('xlsx'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function run() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...fields, mode, format }),
      });
      const ref = res.headers.get('X-QC-Support-Ref');
      const expected =
        format === 'csv'
          ? 'text/csv'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      if (!res.ok || !res.headers.get('content-type')?.startsWith(expected)) {
        const err = await res.json().catch(() => null);
        throw Error((err?.error ?? 'Download unavailable') + (ref ? ` (Support: ${ref})` : ''));
      }
      const blob = await res.blob(),
        url = URL.createObjectURL(blob),
        a = document.createElement('a');
      try {
        a.href = url;
        a.download = `quotecore-${mode}.${format}`;
        document.body.appendChild(a);
        a.click();
      } finally {
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export unavailable');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="rounded-lg border border-slate-200 p-3" data-qc-ui="v2">
      <summary className="cursor-pointer font-semibold">Export data</summary>
      <div className="flex flex-wrap items-end gap-3 mt-2">
        <label className="text-sm">
          Scope{' '}
          <select
            className="block rounded border border-slate-300 p-2"
            value={mode}
            disabled={busy || disabled}
            onChange={(e) => setMode(e.target.value as ExportMode)}
          >
            <option value="quantities">Quantities only</option>
            {pricing && (
              <>
                <option value="pricing">Pricing only</option>
                <option value="combined">Quantities and pricing</option>
              </>
            )}
          </select>
        </label>
        <label className="text-sm">
          Format{' '}
          <select
            className="block rounded border border-slate-300 p-2"
            value={format}
            disabled={busy || disabled}
            onChange={(e) => setFormat(e.target.value as ExportFormat)}
          >
            <option value="xlsx">Excel (.xlsx)</option>
            <option value="csv">CSV (.csv)</option>
          </select>
        </label>
        <QcButton
          variant="secondary"
          disabled={disabled || busy || (!pricing && mode !== 'quantities')}
          onClick={() => void run()}
        >
          {busy ? 'Preparing…' : 'Download'}
        </QcButton>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </details>
  );
}
