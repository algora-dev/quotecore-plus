'use client';
import { useState } from 'react';
import type { QuoteEditReviewResult } from '@/app/lib/intelligence/owner-pilot/quote-edit-review.server';
import { QcButton } from '../ui/v2/QcButton';

type Props = {
  quoteId: string;
  disabled: boolean;
  command: (action: string, fields?: Record<string, unknown>) => Promise<unknown>;
};

/** The parent keys this control by quote and job revision. A failed or stale
 * approval always requires a fresh comparison and a new confirmation. */
export function QuoteEditReview({ quoteId, disabled, command }: Props) {
  const [review, setReview] = useState<QuoteEditReviewResult | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const locked = disabled || pending;

  async function compare(approve: boolean) {
    if (locked || (approve && (!confirmed || !review?.fingerprint))) return;
    setPending(true);
    setReview(null);
    setConfirmed(false);
    setNotice('');
    try {
      if (approve) {
        const response = await command('native-quote-edit-approve', {
          quoteId, approved: true, scope: 'user', fingerprint: review!.fingerprint,
        }) as { quoteEditApproved?: boolean } | null;
        if (response?.quoteEditApproved) {
          setNotice('Personal preference saved. You can remove it in Teach under Saved preferences. Existing quotes keep their edits.');
        } else {
          setNotice('Approval could not be verified. Check Saved preferences before trying again.');
        }
      } else {
        const response = await command('native-quote-edit-review', { quoteId }) as
          { quoteEditReview?: QuoteEditReviewResult } | null;
        if (response?.quoteEditReview) setReview(response.quoteEditReview);
        else setNotice('Could not compare saved settings. Refresh this job and try again.');
      }
    } catch {
      setNotice('Refresh this job and review the saved settings again.');
    } finally {
      setPending(false);
    }
  }

  return <div className="qc-owner-form">
    <div className="qc-owner-actions">
      <QcButton size="sm" disabled={locked} onClick={() => void compare(false)}>
        Review saved quote changes
      </QcButton>
      <small role="status">{notice || (pending ? 'Checking saved settings…' : '')}</small>
    </div>
    {review && <section aria-label="Customer line prices" className="qc-owner-form">
      <h4 className="font-semibold">Customer line prices</h4>
      {review.profileFamily && <>
        <p>At creation, the line price setting was {review.beforeHidden ? 'Hide' : 'Show'}.
          {' '}The saved setting is now {review.currentHidden ? 'Hide' : 'Show'}.</p>
        <small>{review.profileFamily.replace('-', ' ')} roof · {review.status} · Saved {new Date(review.quoteUpdatedAt).toLocaleString()}</small>
        {review.applied && <p><strong>Why this was applied</strong> · Your personal preference matched this drawing’s roof profile at creation. Later edits stay on this quote.</p>}
      </>}
      {review.reason && <p>{review.reason}</p>}
      {review.fingerprint && review.profileFamily && <>
        <p>Hide line prices only on new Intelligence quotes for {review.profileFamily.replace('-', ' ')} roof coverings in my account here. Quote totals, rates and existing quotes stay unchanged.</p>
        <label className="qc-owner-check">
          <input type="checkbox" disabled={locked} checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
          I confirm this saved presentation is final for this job.
        </label>
        <div className="qc-owner-actions">
          <QcButton disabled={locked} onClick={() => {
            setConfirmed(false);
            setReview(null);
            setNotice('This job only. Your saved quote is unchanged.');
          }}>This job only</QcButton>
          <QcButton variant="primary" disabled={locked || !confirmed} onClick={() => void compare(true)}>
            Remember for future similar jobs
          </QcButton>
        </div>
      </>}
    </section>}
  </div>;
}
