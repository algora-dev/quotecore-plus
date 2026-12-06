'use client';
import { useState } from 'react';
import { QcButton } from '../ui/v2/QcButton';
import type {
  NativeReviewResult,
  NativeReviewInput,
} from '@/app/lib/intelligence/owner-pilot/bip-native-review';
import type { NativeActivationResult } from '@/app/lib/intelligence/owner-pilot/bip-native-activation';
import type { NativeComponentPreview } from '@/app/lib/intelligence/owner-pilot/bip-native-activation-preview';
import type { NativeConfigurationApproval } from '@/app/lib/intelligence/owner-pilot/bip-native-approval';
const field = 'qc-owner-input';
const amount = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 4 });
export function NativeConfigurationReview({
  busy,
  revision,
  fingerprint,
  request,
  run,
  approvalEnabled,
  approvalRequest,
  activationEnabled,
  activationRequest,
}: {
  activationEnabled: boolean;
  activationRequest: (
    operation: string,
    fields: Record<string, unknown>,
  ) => Promise<{ nativeActivation?: NativeActivationResult }>;
  approvalEnabled: boolean;
  approvalRequest: (
    operation: string,
    fields: Record<string, unknown>,
  ) => Promise<{
    nativeReview?: NativeReviewResult;
    nativeConfigurationApproval?: NativeConfigurationApproval;
    nativeComponentPreview?: NativeComponentPreview;
  }>;
  busy: boolean;
  revision: number;
  fingerprint: string;
  request: (review?: NativeReviewInput) => Promise<{ nativeReview?: NativeReviewResult }>;
  run: (label: string, fn: () => Promise<void>) => void;
}) {
  const [loaded, setLoaded] = useState<NativeReviewResult>(),
    [result, setResult] = useState<NativeReviewResult['configuration']>(),
    [destination, setDestination] = useState(''),
    [labour, setLabour] = useState(''),
    [waste, setWaste] = useState<'' | 'none' | 'percent'>(''),
    [percent, setPercent] = useState(''),
    [quantity, setQuantity] = useState(''),
    [basis, setBasis] = useState<'' | 'surface' | 'plan'>(''),
    [pitch, setPitch] = useState(''),
    [reason, setReason] = useState(''),
    [confirmed, setConfirmed] = useState(false);
  const [approved, setApproved] = useState(false),
    [saved, setSaved] = useState<NativeConfigurationApproval>(),
    [projection, setProjection] = useState<NativeComponentPreview>();
  const [commercialConfirmed, setCommercialConfirmed] = useState(false),
    [activation, setActivation] = useState<NativeActivationResult>();
  const activate = (check: boolean) =>
    run(
      check
        ? 'Checking native creation receipt…'
        : 'Creating and verifying one approved Smart Component…',
      async () => {
        if (!check && (!saved || !projection || !commercialConfirmed))
          throw Error('Separate component creation approval required');
        setCommercialConfirmed(false);
        const r = await activationRequest(
          check ? 'bip-check-native-activation' : 'bip-activate-native-component',
          check ? {} : { projectionDigest: projection!.projectionDigest, commercialApproved: true },
        );
        if (!r.nativeActivation || (!check && r.nativeActivation.status === 'not-found'))
          throw Error('Native creation not verified; check activation status before retrying');
        if (
          !check &&
          r.nativeActivation.status !== 'not-found' &&
          r.nativeActivation.projectionDigest !== projection!.projectionDigest
        )
          throw Error('Native creation receipt differs from approval');
        setActivation(r.nativeActivation);
      },
    );
  const reset = () => {
    setResult(undefined);
    setConfirmed(false);
    setApproved(false);
    setSaved(undefined);
    setProjection(undefined);
    setCommercialConfirmed(false);
  };
  const persist = (load: boolean) =>
    run(
      load
        ? 'Rechecking saved private configuration…'
        : 'Saving exact private configuration approval…',
      async () => {
        const current = result;
        setSaved(undefined);
        setProjection(undefined);
        setApproved(false);
        setCommercialConfirmed(false);
        if (!load && (!current || !approved || current.holds.length))
          throw Error('Explicit configuration approval required');
        const response = await approvalRequest(
          load ? 'bip-load-native-configuration' : 'bip-approve-native-configuration',
          load
            ? {}
            : {
                review: current!.input,
                reviewDigest: current!.reviewDigest,
                configurationApproved: true,
              },
        );
        const r = response.nativeReview,
          a = response.nativeConfigurationApproval;
        if (
          !r ||
          !r.configuration ||
          !a ||
          r.commercialAuthorized !== false ||
          r.nativeWriteAuthorized !== false ||
          r.profileRevision !== revision ||
          r.fingerprint !== fingerprint ||
          a.review_digest !== r.configuration.reviewDigest ||
          (!load && a.review_digest !== current!.reviewDigest)
        )
          throw Error('Private configuration approval not verified');
        const projected = response.nativeComponentPreview;
        if (
          projected &&
          (projected.commercialAuthorized !== false ||
            projected.nativeWriteAuthorized !== false ||
            projected.reviewDigest !== a.review_digest ||
            projected.profileRevision !== revision ||
            projected.destinationId !== r.configuration.destination.id)
        )
          throw Error('Native component projection not verified');
        setLoaded(r);
        setResult(r.configuration);
        setSaved(a);
        setProjection(projected);
        const i = r.configuration.input;
        setDestination(i.destinationId);
        setLabour(i.labourRate);
        setWaste(i.wasteKind);
        setPercent(i.wastePercent);
        setQuantity(i.sampleQuantity);
        setBasis(i.basis);
        setPitch(i.pitch);
        setReason(i.reason);
        setConfirmed(i.basisConfirmed);
      },
    );
  const read = (review?: NativeReviewInput) =>
    run(
      review ? 'Testing native component configuration…' : 'Rechecking staged native candidate…',
      async () => {
        setResult(undefined);
        setSaved(undefined);
        setProjection(undefined);
        setApproved(false);
        setCommercialConfirmed(false);
        if (!review) {
          setLoaded(undefined);
          reset();
        }
        const r = (await request(review)).nativeReview;
        if (
          !r ||
          r.commercialAuthorized !== false ||
          r.nativeWriteAuthorized !== false ||
          r.fingerprint !== fingerprint ||
          r.profileRevision !== revision ||
          !!r.configuration !== !!review
        )
          throw Error('Native configuration review not verified');
        setLoaded(r);
        setResult(r.configuration);
      },
    );
  const d = loaded?.sourceDraft,
    count = d?.measurementType === 'quantity',
    unit = d?.measurementType === 'area' ? 'm²' : d?.measurementType === 'lineal' ? 'm' : 'each',
    hasPitch = basis === 'plan' && d?.pitchType !== 'none',
    validDecimal = (v: string) => /^\d{1,9}(?:\.\d{1,4})?$/.test(v);
  const ready =
    !!loaded &&
    !!destination &&
    !!waste &&
    !!basis &&
    confirmed &&
    validDecimal(labour) &&
    validDecimal(quantity) &&
    Number(quantity) > 0 &&
    Number(quantity) <= 1000000 &&
    (waste === 'none' || (validDecimal(percent) && Number(percent) <= 100)) &&
    (!hasPitch || (validDecimal(pitch) && Number(pitch) < 90)) &&
    reason.trim().length >= 10 &&
    (!count || (Number.isInteger(Number(quantity)) && waste === 'none' && basis === 'surface'));
  return (
    <section className="qc-owner-card" aria-label="Native configuration review">
      <h4>Review native component configuration</h4>
      <p>
        Stage the private candidate first. Add your own labour and waste rules, then test the
        existing native calculation. The material rate, SKU, measurement type and rulebook pitch
        method remain locked to the reviewed supplier evidence. Testing is read-only. When enabled,
        you can separately save the exact private configuration for later review. No component or
        price is activated by testing or private configuration approval. A separately qualified
        creation action is required.
      </p>
      <QcButton disabled={busy} onClick={() => read()}>
        {loaded ? 'Recheck native review options' : 'Open staged native review'}
      </QcButton>
      {approvalEnabled && (
        <QcButton disabled={busy} onClick={() => persist(true)}>
          Load saved private configuration
        </QcButton>
      )}
      {activationEnabled && (
        <div>
          <QcButton disabled={busy} onClick={() => activate(true)}>
            Check native creation status
          </QcButton>
          {activation && (
            <p role="status">
              {activation.status === 'not-found'
                ? 'No committed receipt for this preparation.'
                : activation.status === 'verified'
                  ? `Native Smart Component ${activation.componentId} created and verified in the existing component library.`
                  : `Creation receipt exists for ${activation.componentId}, but the component has changed or is unavailable. Inspect the ordinary library; creation will not be repeated.`}
            </p>
          )}
        </div>
      )}

      {loaded && d && (
        <>
          <p>
            <strong>
              {String(d.name)} · SKU {String(d.sku)}
            </strong>
          </p>
          <p>
            Source: {loaded.currency} {String(d.sourcePrice)} / {String(d.sourceUnit)} · native
            material cost {loaded.currency} {String(d.materialRate)} / {unit}, tax exclusive.
          </p>
          <p>
            Native measurement: {String(d.measurementType)} · pitch method {String(d.pitchType)} ·
            takeoff slot {String(d.takeoffSlot)}.
          </p>
          <p>
            Current component count: {loaded.options.capacity.used};{' '}
            {loaded.options.capacity.limit === null
              ? 'no explicit custom-billing cap in this snapshot'
              : `cap ${loaded.options.capacity.limit}`}
            . This is not a reservation or activation authorization.
          </p>
          {!loaded.options.libraries.length ? (
            <p>
              No eligible private library available. Create one through the normal component library
              interface, then reopen this review.
            </p>
          ) : (
            <>
              <label>
                Private destination library
                <select
                  className={field}
                  disabled={busy}
                  value={destination}
                  onChange={(e) => {
                    setDestination(e.target.value);
                    reset();
                  }}
                >
                  <option value="">Choose a library</option>
                  {loaded.options.libraries.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="qc-owner-grid">
                <label>
                  Labour cost per {unit} ({loaded.currency})
                  <input
                    className={field}
                    inputMode="decimal"
                    maxLength={14}
                    disabled={busy}
                    value={labour}
                    onChange={(e) => {
                      setLabour(e.target.value);
                      reset();
                    }}
                  />
                </label>
                <label>
                  Waste rule
                  <select
                    className={field}
                    disabled={busy}
                    value={waste}
                    onChange={(e) => {
                      setWaste(e.target.value as typeof waste);
                      setPercent('');
                      reset();
                    }}
                  >
                    <option value="">Choose a waste rule</option>
                    <option value="none">No additional waste</option>
                    {!count && <option value="percent">Percentage allowance</option>}
                  </select>
                </label>
                {waste === 'percent' && (
                  <label>
                    Waste percentage
                    <input
                      className={field}
                      inputMode="decimal"
                      maxLength={8}
                      disabled={busy}
                      value={percent}
                      onChange={(e) => {
                        setPercent(e.target.value);
                        reset();
                      }}
                    />
                  </label>
                )}
              </div>
              <label>
                Illustrative test quantity ({unit})
                <input
                  className={field}
                  inputMode="decimal"
                  maxLength={14}
                  disabled={busy}
                  value={quantity}
                  onChange={(e) => {
                    setQuantity(e.target.value);
                    reset();
                  }}
                />
              </label>
              <label>
                Test measurement basis
                <select
                  className={field}
                  disabled={busy}
                  value={basis}
                  onChange={(e) => {
                    setBasis(e.target.value as typeof basis);
                    setPitch('');
                    reset();
                  }}
                >
                  <option value="">Choose measurement basis</option>
                  <option value="surface">Measured surface / actual quantity</option>
                  {!count && <option value="plan">Projected plan measurement</option>}
                </select>
              </label>
              {hasPitch && (
                <label>
                  Test pitch in degrees
                  <input
                    className={field}
                    inputMode="decimal"
                    maxLength={7}
                    disabled={busy}
                    value={pitch}
                    onChange={(e) => {
                      setPitch(e.target.value);
                      reset();
                    }}
                  />
                </label>
              )}
              <label>
                Reason for the labour and waste settings
                <textarea
                  className={field}
                  value={reason}
                  maxLength={500}
                  disabled={busy}
                  onChange={(e) => {
                    setReason(e.target.value);
                    reset();
                  }}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy}
                  onChange={(e) => {
                    setConfirmed(e.target.checked);
                    setResult(undefined);
                    setSaved(undefined);
                    setProjection(undefined);
                    setApproved(false);
                    setCommercialConfirmed(false);
                  }}
                />{' '}
                I checked the locked supplier and native measurement basis, entered the intended
                labour and waste (including intentional zero), and chose an illustrative
                measurement. This is not a price approval.
              </label>
              <QcButton
                disabled={busy || !ready}
                onClick={() => {
                  if (!ready || !waste || !basis) return;
                  read({
                    destinationId: destination,
                    labourRate: labour,
                    wasteKind: waste,
                    wastePercent: waste === 'none' ? '0' : percent,
                    sampleQuantity: quantity,
                    basis,
                    pitch: hasPitch ? pitch : '0',
                    reason,
                    basisConfirmed: true,
                  });
                }}
              >
                Test native configuration
              </QcButton>
            </>
          )}
          {result && (
            <div role="status">
              <h4>
                {saved ? 'Verified saved private configuration' : 'Native test result — not saved'}
              </h4>
              <p>
                Destination: {result.destination.name}. Measured {amount(result.test.measured)}{' '}
                {unit}; after pitch {amount(result.test.afterPitch)}; after waste{' '}
                {amount(result.test.required)} (allowance {amount(result.test.wasteAdded)}).{' '}
                {result.test.pitchApplied
                  ? 'Native plan pitch method used (zero degrees gives no change).'
                  : 'No pitch correction applied.'}
              </p>
              <p>
                Material cost {loaded.currency} {amount(result.test.materialCost)} · Labour cost{' '}
                {loaded.currency} {amount(result.test.labourCost)} · Total cost {loaded.currency}{' '}
                {amount(result.test.total)}.
              </p>
              <p>
                Native labour follows the required quantity, not the raw measured area. No margin,
                selling price, tax or quote calculated. Any saved approval must be revalidated
                before future activation.
              </p>
              {result.holds.map((h) => (
                <p key={h}>{h}</p>
              ))}
              <details>
                <summary>Inspect exact configured native draft</summary>
                <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {JSON.stringify(result.draft, null, 2)}
                </pre>
              </details>
              {approvalEnabled && !saved && !result.holds.length && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={approved}
                      disabled={busy}
                      onChange={(e) => setApproved(e.target.checked)}
                    />{' '}
                    Save this exact reviewed labour, waste, measurement basis and private
                    destination for later review. This does not authorize component creation or any
                    commercial price.
                  </label>
                  <QcButton disabled={busy || !approved} onClick={() => persist(false)}>
                    Approve and save private configuration
                  </QcButton>
                </>
              )}
              {saved && projection && (
                <details>
                  <summary>Preview exact native Smart Component fields (read-only)</summary>
                  <p>
                    Projection {projection.projectionDigest.slice(0, 12)}… · no component ID or
                    commercial authorization. This projection is the ordinary native component
                    mapping; viewing it does not insert data.
                  </p>
                  <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    {JSON.stringify(projection.fields, null, 2)}
                  </pre>
                </details>
              )}
              {activationEnabled &&
                saved &&
                projection &&
                (!activation || activation.status === 'not-found') && (
                  <div>
                    <p>
                      Isolated qualification only. Create one new active Smart Component in{' '}
                      {result.destination.name}, with the exact displayed configuration. This does
                      not change another component, create an order or send a quote. Discarding the
                      private evidence afterwards does not remove the new component.
                    </p>
                    <label>
                      <input
                        type="checkbox"
                        checked={commercialConfirmed}
                        disabled={busy}
                        onChange={(e) => setCommercialConfirmed(e.target.checked)}
                      />{' '}
                      I authorize creation of this exact native Smart Component in the selected
                      library.
                    </label>
                    <QcButton
                      disabled={busy || !commercialConfirmed}
                      onClick={() => activate(false)}
                    >
                      Create approved Smart Component
                    </QcButton>
                  </div>
                )}
              {saved && (
                <p>
                  Exact approval saved and verified. It is not a capacity reservation or commercial
                  authorization. Changing the BIP profile revokes this private approval; a different
                  configuration requires a fresh preparation.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
