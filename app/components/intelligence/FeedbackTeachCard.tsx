'use client';
import { useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import { CollapsibleSection } from './CollapsibleSection';

const CATEGORIES = [
  'Pricing / Material',
  'Allowance / Waste',
  'Measurements / Pitch',
  'Missing Item',
  'Client / Supplier Rule',
] as const;

export function FeedbackTeachCard({
  jobTitle,
  busy,
  onTeach,
}: {
  jobTitle: string;
  busy: boolean;
  onTeach: (input: {
    subject: string;
    content: string;
    scope: 'company' | 'user';
  }) => Promise<void>;
}) {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('Pricing / Material');
  const [tags, setTags] = useState('');
  const [explanation, setExplanation] = useState('');
  const [scope, setScope] = useState<'company' | 'user'>('company');
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const handleSave = async () => {
    const cleanText = explanation.trim();
    if (!cleanText) return;
    const cleanTags = tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 6);
    const tagBlock = cleanTags.length ? `[${category} | ${cleanTags.join(', ')}]` : `[${category}]`;
    const subject = `${tagBlock} ${jobTitle}`.slice(0, 195);
    await onTeach({
      subject,
      content: cleanText.slice(0, 3900),
      scope,
    });
    setExplanation('');
    setTags('');
    setSavedMessage(
      scope === 'company'
        ? 'Saved to your company knowledge — Intelligence will apply this on future similar jobs.'
        : 'Saved to your personal rules for future jobs.',
    );
  };

  return (
    <CollapsibleSection
      title="Something wrong? Teach Intelligence why"
      subtitle="Log a correction from this job so Intelligence remembers it for future quotes"
      badge="Learning loop"
    >
      <div className="qc-owner-grid">
        <label>
          What area was wrong?
          <select
            className="qc-owner-input"
            disabled={busy}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as (typeof CATEGORIES)[number]);
              setSavedMessage(null);
            }}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label>
          Applies to (optional tags, comma-separated)
          <input
            className="qc-owner-input"
            disabled={busy}
            maxLength={120}
            placeholder="e.g. longrun, steep pitch, coastal, Colorsteel"
            value={tags}
            onChange={(e) => {
              setTags(e.target.value);
              setSavedMessage(null);
            }}
          />
        </label>
      </div>
      <label style={{ display: 'block', marginTop: 10 }}>
        What was wrong &amp; what should Intelligence do next time?
        <textarea
          className="qc-owner-input"
          rows={3}
          maxLength={3900}
          disabled={busy}
          placeholder="e.g. Always add 12% waste on valleys over 30° pitch, or never include standard butyl flashing on concrete tile re-roofs."
          value={explanation}
          onChange={(e) => {
            setExplanation(e.target.value);
            setSavedMessage(null);
          }}
        />
      </label>
      <div className="qc-owner-actions" style={{ marginTop: 10, alignItems: 'center' }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
          <input
            type="checkbox"
            checked={scope === 'company'}
            disabled={busy}
            onChange={(e) => setScope(e.target.checked ? 'company' : 'user')}
          />
          Apply to whole company
        </label>
        <QcButton variant="primary" disabled={busy || !explanation.trim()} onClick={handleSave}>
          Teach Intelligence for future jobs
        </QcButton>
      </div>
      {savedMessage && (
        <p role="status" style={{ marginTop: 8 }}>
          <span className="qc-intel-pill" data-tone="success">
            Learned
          </span>{' '}
          {savedMessage}
        </p>
      )}
    </CollapsibleSection>
  );
}
