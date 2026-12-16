'use client';
import { UnassignedMeasurements, type IntelligenceSource } from '@/app/components/intelligence/UnassignedMeasurements';
import { QuoteJourneyContext } from '@/app/components/quote-entry/QuoteJourneyContext';
import { useState, useRef, useEffect, useId, type ReactNode, Fragment } from 'react';
import Link from 'next/link';
import { COMPONENT_FOCUS_EVENT, componentFocusId } from '@/app/lib/smart-assistant/v2/component-focus';
import { addQuoteRoofArea, updateQuoteRoofArea, removeQuoteRoofArea, toggleAreaLock, addRoofAreaEntry, removeRoofAreaEntry, addQuoteComponent, addQuoteComponentsBulk, moveQuoteComponentsToArea, removeQuoteComponent, addComponentEntry, removeComponentEntry, updateComponentSettings, useRoofAreaTotal, updateQuoteMargins, combineLinealEntries, splitLinealEntries, createSharedMeasurement, removeSharedMeasurement } from '../actions';
import { getTradeLabels } from '@/app/lib/trades/labels';
import { computeQuoteTotals } from '@/app/lib/pricing/engine';
import { entryLabel, addMoreLabel, measurementTypeLabel } from '@/app/lib/types';
// Use the polymorphic helpers for any user-input -> metric conversion. They
// dispatch correctly across all three systems (metric / imperial_ft /
// imperial_rs) so we don't have to branch on the system manually anywhere
// the user types a number into an Imperial quote.
import {
  
  linearInputToMetric,
  areaInputToMetric,
  volumeInputToMetric,
} from '@/app/lib/measurements/conversions';
import { normalizeMeasurementSystem } from '@/app/lib/types';
import { formatArea, formatLinear, formatVolume, getUnitLabel } from '@/app/lib/measurements/displayHelpers';
import type { QuoteRow, QuoteRoofAreaRow, QuoteRoofAreaEntryRow, QuoteComponentRow, QuoteComponentEntryRow, ComponentLibraryRow, InputMode, QuoteSharedMeasurementRow } from '@/app/lib/types';
// MeasurementSystemToggle removed: a quote's measurement system is locked at
// creation time and cannot be changed afterwards (see
// QuoteDetailsForm + convertQuoteMeasurementSystem).
import { QuoteNameEditor } from './QuoteNameEditor';
import { ConfirmQuoteButton } from './ConfirmQuoteButton';
import type { ReviewMarginResult } from '@/app/components/quote-entry/reviewCompletion';
import { CurrencySelector } from './CurrencySelector';
import { FilesManager } from './FilesManager';
import { formatCurrency, getEffectiveCurrency } from '@/app/lib/currency/currencies';
import { ConfirmModal } from '@/app/components/ConfirmModal';
import { CreateSmartComponentModal } from '@/app/components/CreateSmartComponentModal';
import type { MeasurementSystem } from '@/app/lib/types';
// F-15: Extracted sub-components
import { RoofAreaCard } from './quote-builder/RoofAreaCard';
import { ExpandableComponent } from './quote-builder/ExpandableComponent';
import { AddFromLibrary } from './quote-builder/AddFromLibrary';
import { ComponentReplacement } from './quote-builder/ComponentReplacement';
import { GuidedQuoteSetup } from './quote-builder/GuidedQuoteSetup';
import { formatQuantity, formatPricedQuantity } from './quote-builder/helpers';
import { ScrollIndicator } from '@/app/components/ui/ScrollIndicator';
import { QcButton } from '@/app/components/ui/v2/QcButton';
import { QcInput } from '@/app/components/ui/v2/QcField';
import { QcNotice, QcStatusBadge } from '@/app/components/ui/v2/QcSurface';
import { QcWorkflowStepper } from '@/app/components/ui/v2/QcWorkflowStepper';
import { QcMoneySummary } from '@/app/components/ui/v2/QcMoneySummary';
import { useQcFeedback } from '@/app/components/ui/v2/useQcFeedback';
import './quote-builder/quote-builder.css';

type Phase = 'areas' | 'components' | 'extras' | 'review';

interface SupportingFile {
  storagePath: string;
  id: string;
  fileName: string;
  fileSize: number;
  url: string;
  uploadedAt: string;
}

interface Props {
  quote: QuoteRow;
  initialRoofAreas: QuoteRoofAreaRow[];
  initialRoofAreaEntries: Record<string, QuoteRoofAreaEntryRow[]>;
  initialComponents: QuoteComponentRow[];
  intelligenceSource?: IntelligenceSource | null;
  componentReplacementEnabled?: boolean;
  initialEntries: Record<string, QuoteComponentEntryRow[]>;
  initialSharedMeasurements?: QuoteSharedMeasurementRow[];
  libraryComponents: ComponentLibraryRow[];
  workspaceSlug: string;
  companyDefaultCurrency: string;
  planUrl: string | null;
  planName: string | null;
  supportingFiles: SupportingFile[];
  hasExistingTakeoff?: boolean;
  linesImageUrl?: string | null;
  planStoragePath?: string | null;
  allPlans?: { pageId: string; pageOrder: number; pageName: string; thumbnailUrl: string | null; areas: string[] }[];
  takeoffData?: any[];
  externalPhase?: Phase; // NEW: For URL-based navigation (v2)
  onPhaseChange?: (phase: Phase) => void; // NEW: Callback when phase changes
  /** When true the company is over storage - block file uploads. */
  isOverStorage?: boolean;
  /** Company defaults for mid-quote Smart Component™ creation. */
  companyMeasurementSystem?: MeasurementSystem;
  companyDefaultTrade?: string;
  collections?: { id: string; name: string; is_bootstrap: boolean }[];
}

export function QuoteBuilder({
  quote: initialQuote,
  initialRoofAreas,
  initialRoofAreaEntries,
  initialComponents,
  intelligenceSource,
  componentReplacementEnabled = false,
  initialEntries,
  initialSharedMeasurements,
  libraryComponents,
  workspaceSlug,
  companyDefaultCurrency,
  planUrl,
  planName,
  supportingFiles,
  hasExistingTakeoff = false,
  linesImageUrl = null,
  planStoragePath = null,
  allPlans = [],
  takeoffData: _takeoffData = [],
  externalPhase,
  onPhaseChange,
  isOverStorage,
  companyMeasurementSystem = 'metric',
  companyDefaultTrade = 'roofing',
  collections = [],
}: Props) {
  console.log('[QuoteBuilder] Received components:', initialComponents.length, initialComponents.map(c => ({ name: c.name, type: c.component_type })));
  const { notify, feedback } = useQcFeedback();
  const newAreaId = useId();
  const materialMarginId = useId();
  const labourMarginId = useId();
  const [internalPhase, setInternalPhase] = useState<Phase>('areas');
  const manualEntry = initialQuote.entry_mode === 'manual';
  const [workspaceMode, setWorkspaceMode] = useState<'guided' | 'advanced'>(manualEntry ? 'guided' : 'advanced');
  
  // Use external phase if provided, otherwise use internal
  const phase = externalPhase ?? internalPhase;
  const setPhase = (newPhase: Phase) => {
    if (reviewCompleting) return;
    if (onPhaseChange) {
      onPhaseChange(newPhase);
    } else {
      setInternalPhase(newPhase);
    }
  };
  const [quote, setQuote] = useState(initialQuote);
  // Phase 8: trade-aware labels + convenience flag.
  const tradeLabels = getTradeLabels((quote as { trade?: string }).trade);
  // (2026-07-12) quoteIsGeneric removed: no-area component rendering now
  // applies to ALL trades, since roofing quotes can skip area creation too.
  // Update quote state when props change (e.g., after currency change)
  useEffect(() => {
    setQuote(initialQuote);
  }, [initialQuote.currency, initialQuote.measurement_system]);
  
  // Margin controls state
  const [materialMarginEnabled, setMaterialMarginEnabled] = useState(quote.material_margin_enabled ?? true);
  const [laborMarginEnabled, setLaborMarginEnabled] = useState(quote.labor_margin_enabled ?? true);
  const [materialMarginPercent, setMaterialMarginPercent] = useState<string>(
    (quote.material_margin_percent ?? 0).toString()
  );
  const [laborMarginPercent, setLaborMarginPercent] = useState<string>(
    (quote.labor_margin_percent ?? 0).toString()
  );
  const [marginSaving, setMarginSaving] = useState(false);
  const [reviewCompleting, setReviewCompleting] = useState(false);
  const marginSectionRef = useRef<HTMLDivElement>(null);
  
  const [roofAreas, setRoofAreas] = useState(initialRoofAreas);
  const [roofAreaEntries, setRoofAreaEntries] = useState(initialRoofAreaEntries);
  const [components, setComponents] = useState(initialComponents);
  const [replacementFor,setReplacementFor]=useState<string|null>(null);
  const canReplace=componentReplacementEnabled&&quote.status==='draft';
  const [entries, setEntries] = useState(initialEntries);
  // Shared measurements (owner 2026-10-19): persistent quote-scoped share
  // offers - any eligible lineal component can reuse them in one click.
  const [sharedMeasurements, setSharedMeasurements] = useState<QuoteSharedMeasurementRow[]>(initialSharedMeasurements ?? []);
  // Assistant navigation only reveals an already-loaded component. It never
  // mutates data or turns a card/navigation event into approval.
  const [assistantFocus, setAssistantFocus] = useState<{ id: string; request: number } | null>(null);
  const focusHandler = useRef<() => void>(() => {});
  focusHandler.current = () => {
    const id = componentFocusId(window.location.search);
    const component = components.find(c => c.id === id);
    if (!component) return;
    const destinationPhase = component.component_type === 'extra' && roofAreas.length > 0 ? 'extras' : 'components';
    // On a fresh digital route the URL already selected the phase. Do not
    // rewrite its query before the assistant has acknowledged navigation.
    if (phase !== destinationPhase) setPhase(destinationPhase);
    setAssistantFocus(previous => ({ id: component.id, request: (previous?.request ?? 0) + 1 }));
  };
  useEffect(() => {
    const focus = () => focusHandler.current();
    focus();
    window.addEventListener(COMPONENT_FOCUS_EVENT, focus);
    window.addEventListener('popstate', focus);
    return () => { window.removeEventListener(COMPONENT_FOCUS_EVENT, focus); window.removeEventListener('popstate', focus); };
    // Reopening the same card sends an explicit event; ordinary rerenders or
    // manual phase changes must not keep snapping back to this component.
  }, [quote.id]);


  // localLibrary: lifted from prop so newly-created mid-quote components are
  // immediately available for future adds in the same session.
  // Quote's default library (set at creation). Non-restrictive: it only
  // pre-selects the AddFromLibrary picker; users can switch libraries and
  // mix components from any of them (owner 2026-10-17).
  const defaultCollectionId = (quote as { component_collection_id?: string | null }).component_collection_id ?? null;
  const [localLibrary, setLocalLibrary] = useState<ComponentLibraryRow[]>(libraryComponents);
  // Mid-quote Smart Component™ creation modal state.
  const [showCreateComponentModal, setShowCreateComponentModal] = useState(false);
  const [createCompForAreaId, setCreateCompForAreaId] = useState<string | null>(null);
  const [createCompType, setCreateCompType] = useState<'main' | 'extra'>('main');
  const [newAreaLabel, setNewAreaLabel] = useState('');
  const [areaPendingDelete, setAreaPendingDelete] = useState<{ id: string; label: string } | null>(null);
  const [areaDeleting, setAreaDeleting] = useState(false);
  // Empty-quote guard: when the user clicks Confirm without any roof areas
  // or main components, we show an explanation modal instead of confirming
  // a hollow quote. Clicking OK bounces them back to the Roof Areas phase.
  const [showEmptyQuoteGuard, setShowEmptyQuoteGuard] = useState<null | 'no-areas' | 'no-main-components'>(null);

  const mainComps = components.filter(c => c.component_type === 'main');
  const extraComps = components.filter(c => c.component_type === 'extra');
  const wholeJobComps = mainComps.filter(c => !c.quote_roof_area_id);
  console.log('[QuoteBuilder] Filtered - mainComps:', mainComps.length, 'extraComps:', extraComps.length);
  const totalRoofSqm = roofAreas.reduce((sum, a) => sum + (a.computed_sqm ?? 0), 0);
  
  // Get effective currency for display
  const effectiveCurrency = getEffectiveCurrency(quote.currency, companyDefaultCurrency);

  const engineComps = components.map(c => ({
    id: c.id,
    name: c.name,
    componentType: c.component_type as 'main' | 'extra',
    measurementType: c.measurement_type as 'area' | 'lineal' | 'quantity' | 'fixed',
    inputMode: c.input_mode as 'final' | 'calculated',
    finalValue: c.final_value ?? undefined,
    calcRawValue: c.calc_raw_value ?? undefined,
    calcPitchDegrees: c.calc_pitch_degrees ?? undefined,
    calcPitchFactor: c.calc_pitch_factor ?? undefined,
    wasteType: c.waste_type as 'percent' | 'fixed' | 'none',
    wastePercent: c.waste_percent,
    wasteFixed: c.waste_fixed,
    finalQuantity: c.final_quantity ?? undefined,
    materialRate: c.material_rate,
    labourRate: c.labour_rate,
    materialCost: c.material_cost,
    labourCost: c.labour_cost,
    isRateOverridden: c.is_rate_overridden,
    isQuantityOverridden: c.is_quantity_overridden,
    isWasteOverridden: c.is_waste_overridden,
    isPitchOverridden: c.is_pitch_overridden,
    isCustomerVisible: c.is_customer_visible,
    pricingUnit: c.pricing_unit ?? undefined,
  }));

  const totals = computeQuoteTotals(engineComps, {
    materialMarginPct: (quote.material_margin_enabled ?? true) 
      ? (quote.material_margin_percent ?? 0) 
      : 0,
    labourMarginPct: (quote.labor_margin_enabled ?? true) 
      ? (quote.labor_margin_percent ?? 0) 
      : 0,
    taxRate: quote.tax_rate
  });

  const allAreasLocked = roofAreas.every(a => a.is_locked);

  async function handleAddArea(labelOverride?: string): Promise<QuoteRoofAreaRow | null> {
    const label = (labelOverride ?? newAreaLabel).trim();
    if (!label) return null;
    const created = await addQuoteRoofArea(quote.id, label);
    setRoofAreas(prev => [...prev, created]);
    setRoofAreaEntries(prev => ({ ...prev, [created.id]: [] }));
    if (labelOverride == null) setNewAreaLabel('');
    return created;
  }

  async function handleUpdateArea(id: string, updates: Parameters<typeof updateQuoteRoofArea>[1]) {
    const updated = await updateQuoteRoofArea(id, updates);
    setRoofAreas(prev => prev.map(a => a.id === id ? updated : a));
    if (updates.calc_pitch_degrees && updates.calc_pitch_degrees > 0 && !quote.global_pitch_degrees) {
      setQuote(prev => ({ ...prev, global_pitch_degrees: updates.calc_pitch_degrees! }));
    }
  }

  async function handleToggleLock(id: string, locked: boolean) {
    await toggleAreaLock(id, locked);
    setRoofAreas(prev => prev.map(a => a.id === id ? { ...a, is_locked: locked } : a));
  }

  async function handleAddRoofAreaEntry(areaId: string, widthInput: number, lengthInput: number) {
    const area = roofAreas.find(a => a.id === areaId);
    if (!area) return;
    // Convert imperial inputs to metric for storage. linearInputToMetric()
    // is a no-op for metric quotes and converts feet -> meters for both
    // imperial_ft and imperial_rs.
    const widthM = linearInputToMetric(widthInput, quote.measurement_system);
    const lengthM = linearInputToMetric(lengthInput, quote.measurement_system);
    const entry = await addRoofAreaEntry(areaId, widthM, lengthM, area.calc_pitch_degrees ?? 0);
    setRoofAreaEntries(prev => ({ ...prev, [areaId]: [...(prev[areaId] ?? []), entry] }));
    const areaEnts = [...(roofAreaEntries[areaId] ?? []), entry];
    const totalSqm = areaEnts.reduce((s, e) => s + Number(e.sqm), 0);
    setRoofAreas(prev => prev.map(a => a.id === areaId ? { ...a, computed_sqm: totalSqm } : a));
  }

  async function handleRemoveRoofAreaEntry(entryId: string, areaId: string) {
    await removeRoofAreaEntry(entryId, areaId);
    const updated = (roofAreaEntries[areaId] ?? []).filter(e => e.id !== entryId);
    setRoofAreaEntries(prev => ({ ...prev, [areaId]: updated }));
    const totalSqm = updated.reduce((s, e) => s + Number(e.sqm), 0);
    setRoofAreas(prev => prev.map(a => a.id === areaId ? { ...a, computed_sqm: totalSqm } : a));
  }

  function handleRemoveArea(id: string) {
    const area = roofAreas.find(a => a.id === id);
    setAreaPendingDelete({ id, label: area?.label || `this ${tradeLabels.areaSingularLabel.toLowerCase()}` });
  }

  async function confirmRemoveArea() {
    if (!areaPendingDelete) return;
    setAreaDeleting(true);
    try {
      await removeQuoteRoofArea(areaPendingDelete.id);
      setRoofAreas(prev => prev.filter(a => a.id !== areaPendingDelete.id));
      setComponents(prev => prev.filter(c => c.quote_roof_area_id !== areaPendingDelete.id));
      setAreaPendingDelete(null);
    } catch (err) {
      await notify(err instanceof Error ? err.message : `Failed to delete ${tradeLabels.areaSingularLabel.toLowerCase()}`);
    } finally {
      setAreaDeleting(false);
    }
  }

  async function handleAddFromLibrary(libId: string, areaId: string | null, type: 'main' | 'extra'): Promise<QuoteComponentRow | null> {
    const lib = localLibrary.find(c => c.id === libId);
    if (!lib) return null;
    const created = await addQuoteComponent(quote.id, {
      quote_roof_area_id: areaId ?? undefined,
      component_library_id: libId,
      name: lib.name,
      component_type: type,
      measurement_type: lib.measurement_type,
      material_rate: lib.default_material_rate,
      labour_rate: lib.default_labour_rate,
      waste_type: lib.default_waste_type,
      waste_percent: lib.default_waste_percent,
      waste_fixed: lib.default_waste_fixed,
      pitch_type: lib.default_pitch_type,
    });
    setComponents(prev => [...prev, created]);
    setEntries(prev => ({ ...prev, [created.id]: [] }));
    return created;
  }

  /** Batch add (owner 2026-10-17): every selected component in one server
   *  round trip; rows land in the same order they were ticked. */
  async function handleAddFromLibraryBatch(libIds: string[], areaId: string | null, type: 'main' | 'extra'): Promise<QuoteComponentRow[]> {
    if (!libIds.length) return [];
    const created = await addQuoteComponentsBulk(quote.id, libIds, {
      quote_roof_area_id: areaId ?? undefined,
      component_type: type,
    });
    setComponents(prev => [...prev, ...created]);
    setEntries(prev => {
      const next = { ...prev };
      for (const c of created) next[c.id] = [];
      return next;
    });
    return created;
  }

  /**
   * Called when a new Smart Component™ is created mid-quote via the modal.
   * Adds to localLibrary (so it’s available for future adds this session)
   * then immediately creates the quote_component row.
   */
  async function handleComponentCreated(comp: ComponentLibraryRow) {
    setLocalLibrary(prev => [...prev, comp]);
    // Directly create the quote component from the returned library row
    // (avoids relying on the state update being synchronous).
    const created = await addQuoteComponent(quote.id, {
      quote_roof_area_id: createCompForAreaId ?? undefined,
      component_library_id: comp.id,
      name: comp.name,
      component_type: createCompType,
      measurement_type: comp.measurement_type,
      material_rate: comp.default_material_rate,
      labour_rate: comp.default_labour_rate,
      waste_type: comp.default_waste_type,
      waste_percent: comp.default_waste_percent,
      waste_fixed: comp.default_waste_fixed,
      pitch_type: comp.default_pitch_type,
    });
    setComponents(prev => [...prev, created]);
    setEntries(prev => ({ ...prev, [created.id]: [] }));
    setShowCreateComponentModal(false);
  }

  async function handleRemoveComponent(id: string) {
    await removeQuoteComponent(id);
    setComponents(prev => prev.filter(c => c.id !== id));
    setEntries(prev => {
      const n = { ...prev };
      delete n[id];
      return n;
    });
  }

  async function handleAddEntry(compId: string, rawInputValue: number, options?: { bypassHeightMultiplier?: boolean; bypassDepthMultiplier?: boolean; convertAs?: 'area' | 'linear' | 'volume' | 'none'; entryHeightM?: number | null; entryDepthM?: number | null }) {
    const comp = components.find(c => c.id === compId);
    // Convert imperial inputs to metric for storage. The helpers handle the
    // 3 systems correctly:
    //   - imperial_ft: ft -> m (linear), ft² -> m² (area), ft³ -> m³ (volume)
    //   - imperial_rs: ft -> m (linear), RS  -> m² (area)
    //   - metric:     pass through
    //   - quantity / fixed: pass through (no unit attached)
    let rawValue = rawInputValue;
    const mt = comp?.measurement_type as string;
    // 'none' = caller already converted to metric; skip auto-conversion.
    const convertAs = options?.convertAs === undefined
      ? (mt === 'area' || mt === 'irregular_area' ? 'area'
        : mt === 'length_x_height' || mt === 'multi_lineal_lxh' ? 'linear'
        : mt === 'volume' || mt === 'volume_3d' ? 'volume'
        : mt === 'lineal' || mt === 'linear' || mt === 'multi_lineal' || mt === 'curved_line' || mt === 'quantity_by_spacing' ? 'linear'
        : null)
      : (options?.convertAs === 'none' ? null : options?.convertAs);
    if (convertAs === 'area') {
      rawValue = areaInputToMetric(rawInputValue, quote.measurement_system);
    } else if (convertAs === 'volume') {
      rawValue = volumeInputToMetric(rawInputValue, quote.measurement_system);
    } else if (convertAs === 'linear') {
      rawValue = linearInputToMetric(rawInputValue, quote.measurement_system);
    }
    const areaPitch = comp?.quote_roof_area_id
      ? roofAreas.find(a => a.id === comp.quote_roof_area_id)?.calc_pitch_degrees ?? null
      : null;
    const entry = await addComponentEntry(compId, rawValue, areaPitch, options);
    const totals = (entry as { componentTotals?: { final_quantity: number; priced_quantity: number | null; material_cost: number; labour_cost: number; required_units: number | null } }).componentTotals;
    setEntries(prev => ({ ...prev, [compId]: [...(prev[compId] ?? []), entry] }));
    setComponents(prev => prev.map(c => c.id === compId ? {
      ...c,
      final_quantity: totals?.final_quantity ?? c.final_quantity,
      priced_quantity: totals ? totals.priced_quantity : c.priced_quantity,
      material_cost: totals?.material_cost ?? c.material_cost,
      labour_cost: totals?.labour_cost ?? c.labour_cost,
      required_units: totals ? totals.required_units : (c as typeof c & { required_units?: number | null }).required_units,
    } : c));
  }

  async function handleUseRoofArea(compId: string, roofAreaSqm: number, options?: { bypassHeightMultiplier?: boolean }) {
    const _comp = components.find(c => c.id === compId);
    // Roof area total is already pitched - don't apply pitch again
    // `useRoofAreaTotal` is a server action, not a React hook - React's
    // rules-of-hooks heuristic flags it on the `use*` name. Renaming the
    // action is a larger change; suppress here is the lower-risk path.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const entry = await useRoofAreaTotal(compId, roofAreaSqm, null);
    const totals = (entry as { componentTotals?: { final_quantity: number; priced_quantity: number | null; material_cost: number; labour_cost: number; required_units: number | null } }).componentTotals;
    setEntries(prev => ({ ...prev, [compId]: [...(prev[compId] ?? []), entry] }));
    setComponents(prev => prev.map(c => c.id === compId ? {
      ...c,
      final_quantity: totals?.final_quantity ?? c.final_quantity,
      priced_quantity: totals ? totals.priced_quantity : c.priced_quantity,
      material_cost: totals?.material_cost ?? c.material_cost,
      labour_cost: totals?.labour_cost ?? c.labour_cost,
      required_units: totals ? totals.required_units : (c as typeof c & { required_units?: number | null }).required_units,
    } : c));
  }

  /** Shared measurements (owner directive 2026-10-19): share one /
   *  combined / all entries of a lineal component as a persistent
   *  quote-scoped offer (snapshot in metric metres). */
  async function handleShareMeasurements(mode: 'entry' | 'combined' | 'all', compId: string, entryIds: string[]) {
    const comp = components.find(c => c.id === compId);
    if (!comp) return;
    const compEntries = entries[compId] ?? [];
    const selected = mode === 'all' ? compEntries : compEntries.filter(e => entryIds.includes(e.id));
    if (!selected.length) return;
    const value = selected.reduce((sum, e) => sum + Number(e.raw_value ?? 0), 0);
    if (!(value > 0)) return;
    const created = await createSharedMeasurement(quote.id, {
      kind: 'lineal',
      mode,
      label: comp.name,
      value,
      sourceComponentId: compId,
      sourceComponentName: comp.name,
      sourceEntryIds: selected.map(e => e.id),
    });
    setSharedMeasurements(prev => [...prev, created]);
  }

  async function handleRemoveShared(id: string) {
    await removeSharedMeasurement(id);
    setSharedMeasurements(prev => prev.filter(o => o.id !== id));
  }

  /** Apply a shared offer as a normal entry - the target component's own
   *  pitch/waste/spacing maths applies, exactly like a typed value. */
  async function handleApplyShared(compId: string, sharedId: string) {
    const shared = sharedMeasurements.find(o => o.id === sharedId);
    const comp = components.find(c => c.id === compId);
    if (!shared || !comp) return;
    const areaPitch = comp.quote_roof_area_id
      ? roofAreas.find(a => a.id === comp.quote_roof_area_id)?.calc_pitch_degrees ?? null
      : null;
    const entry = await addComponentEntry(compId, Number(shared.value), areaPitch, { sharedFrom: { id: shared.id, label: shared.source_component_name } });
    const totals = (entry as { componentTotals?: { final_quantity: number; priced_quantity: number | null; material_cost: number; labour_cost: number; required_units: number | null } }).componentTotals;
    setEntries(prev => ({ ...prev, [compId]: [...(prev[compId] ?? []), entry] }));
    setComponents(prev => prev.map(c => c.id === compId ? {
      ...c,
      final_quantity: totals?.final_quantity ?? c.final_quantity,
      priced_quantity: totals ? totals.priced_quantity : c.priced_quantity,
      material_cost: totals?.material_cost ?? c.material_cost,
      labour_cost: totals?.labour_cost ?? c.labour_cost,
      required_units: totals ? totals.required_units : (c as typeof c & { required_units?: number | null }).required_units,
    } : c));
  }

  async function handleRemoveEntry(entryId: string, compId: string) {
    const totals = await removeComponentEntry(entryId, compId);
    const updated = (entries[compId] ?? []).filter(e => e.id !== entryId);
    setEntries(prev => ({ ...prev, [compId]: updated }));
    setComponents(prev => prev.map(c => c.id === compId ? {
      ...c,
      final_quantity: totals?.final_quantity ?? c.final_quantity,
      priced_quantity: totals ? totals.priced_quantity : c.priced_quantity,
      material_cost: totals?.material_cost ?? c.material_cost,
      labour_cost: totals?.labour_cost ?? c.labour_cost,
      required_units: totals ? totals.required_units : (c as typeof c & { required_units?: number | null }).required_units,
    } : c));
  }

  /** Phase 6.5: collapse all entries on a lineal-shaped component into
   *  one combined entry. Updates local state in-place using the new entry
   *  + recalculated component totals returned by the server action - no
   *  page reload, which previously reset the manual-mode tab state back
   *  to Roof Areas (the internal useState default in QuoteBuilder). */
  async function handleCombineEntries(compId: string) {
    const result = await combineLinealEntries(compId);
    if (!result.ok || !result.combinedEntry) {
      await notify(result.error ?? 'Could not combine entries.');
      return;
    }
    // Replace this component's entries array with the single combined row.
    // QuoteComponentEntryRow is stale on the Phase 2 is_combined / combined_from
    // columns; the read sites cast at the boundary so the looser shape is fine.
    setEntries((prev) => ({
      ...prev,
      [compId]: [result.combinedEntry as unknown as QuoteComponentEntryRow],
    }));
    if (result.componentTotals) {
      setComponents((prev) =>
        prev.map((c) =>
          c.id === compId
            ? {
                ...c,
                final_quantity: result.componentTotals!.final_quantity,
                priced_quantity: result.componentTotals!.priced_quantity,
                material_cost: result.componentTotals!.material_cost,
                labour_cost: result.componentTotals!.labour_cost,
              }
            : c,
        ),
      );
    }
  }

  /** Phase 6.5: split a combined entry back into its source rows. Same
   *  in-place state update pattern as combine. */
  async function handleSplitEntries(compId: string) {
    const result = await splitLinealEntries(compId);
    if (!result.ok || !result.restoredEntries) {
      await notify(result.error ?? 'Could not split entries.');
      return;
    }
    setEntries((prev) => ({
      ...prev,
      [compId]: result.restoredEntries as unknown as QuoteComponentEntryRow[],
    }));
    if (result.componentTotals) {
      setComponents((prev) =>
        prev.map((c) =>
          c.id === compId
            ? {
                ...c,
                final_quantity: result.componentTotals!.final_quantity,
                priced_quantity: result.componentTotals!.priced_quantity,
                material_cost: result.componentTotals!.material_cost,
                labour_cost: result.componentTotals!.labour_cost,
              }
            : c,
        ),
      );
    }
  }

  async function handleUpdateCompSettings(
    compId: string,
    updates: {
      input_mode?: InputMode;
      quote_roof_area_id?: string | null;
      use_custom_pitch?: boolean;
      custom_pitch_degrees?: number | null;
    }
  ) {
    await updateComponentSettings(compId, updates);
    setComponents(prev => prev.map(c => c.id === compId ? { ...c, ...updates } : c));
  }

  /** Batch move (owner 2026-11-16): whole-job components → work area, one round trip. */
  async function handleMoveComponentsToArea(componentIds: string[], areaId: string) {
    await moveQuoteComponentsToArea(componentIds, areaId);
    setComponents(prev => prev.map(c => componentIds.includes(c.id) ? { ...c, quote_roof_area_id: areaId } : c));
  }


  // Helper to format component quantity with correct units
  function formatQuantity(qty: number, measurementType: string): string {
    if (measurementType === 'area') {
      return formatArea(qty, quote.measurement_system);
    }
    if (measurementType === 'lineal') {
      return formatLinear(qty, quote.measurement_system);
    }
    return `${qty.toFixed(1)} ${getUnitLabel(measurementType as any, quote.measurement_system)}`;
  }

  // Fixed Quantity strategies: show rounded purchasable units (priced_quantity)
  // with actual in italic brackets e.g. "5 (4.84)". per_unit = NULL priced_quantity
  // so falls back to formatQuantity, rendering exactly as before.
  function formatPricedQuantity(c: { final_quantity: number | null; priced_quantity?: number | string | null; pack_size_snapshot?: number | string | null; measurement_type: string }): ReactNode {
    const actual = Number(c.final_quantity ?? 0);
    // Supabase returns numeric columns as strings at runtime - use Number().
    const priced = c.priced_quantity != null ? Number(c.priced_quantity) : null;
    const packSnap = c.pack_size_snapshot != null ? Number(c.pack_size_snapshot) : null;
    if (priced != null && !isNaN(priced)) {
      const fractional = packSnap && !isNaN(packSnap) && packSnap > 0 ? actual / packSnap : actual;
      return (
        <>
          {priced.toFixed(0)} <span className="italic text-slate-400">({fractional.toFixed(2)})</span>
        </>
      );
    }
    return formatQuantity(actual, c.measurement_type);
  }

  const phases: { key: Phase; label: string; description: string }[] = [
    { key: 'areas', label: tradeLabels.builderStepLabel, description: 'Define your areas' },
    { key: 'components', label: 'Components', description: 'Measurements and pricing' },
    { key: 'extras', label: 'Extras', description: 'Other items and services' },
    { key: 'review', label: 'Review', description: 'Margins and next steps' },
  ];
  const phaseHelp: Record<Phase, string> = {
    areas: tradeLabels.areaIsOptional
      ? 'Add and confirm areas when useful, or continue to Components to price your work directly.'
      : 'Group measurements in areas, or continue to Components to enter a total area, length or quantity directly.',
    components: 'Choose your Smart Components, then add or check their measurements.',
    extras: 'Add saved extras for the other items and services this quote needs.',
    review: 'Check the quantities, costs and margins, then prepare the customer quote or return to Job Space.',
  };

  // Existing validation, update payload and calculation semantics are unchanged.
  // Report the result to Review completion so a failed save is not silent.
  // Continuing with the last saved margins remains an explicit non-blocking option.
  const handleSaveMargins = async (): Promise<ReviewMarginResult> => {
    const matPercent = parseFloat(materialMarginPercent);
    const labPercent = parseFloat(laborMarginPercent);

    if (isNaN(matPercent) || matPercent < 0 || matPercent > 100) {
      return { status: 'not-saved', message: 'Item Cost margin must be between 0 and 100%.' };
    }

    if (isNaN(labPercent) || labPercent < 0 || labPercent > 100) {
      return { status: 'not-saved', message: 'Labour margin must be between 0 and 100%.' };
    }

    setMarginSaving(true);
    try {
      await updateQuoteMargins(quote.id, {
        materialMarginPercent: materialMarginEnabled ? matPercent : null,
        laborMarginPercent: laborMarginEnabled ? labPercent : null,
        materialMarginEnabled,
        laborMarginEnabled,
      });

      // Update local quote state
      setQuote({
        ...quote,
        material_margin_percent: matPercent,
        labor_margin_percent: labPercent,
        material_margin_enabled: materialMarginEnabled,
        labor_margin_enabled: laborMarginEnabled,
      });
      return { status: 'saved' };
    } catch (err) {
      console.error('Failed to save margins:', err);
      return { status: 'not-saved', message: 'The margin changes could not be saved. Check your connection and try again.' };
    } finally {
      setMarginSaving(false);
    }
  };

  return (
    <>
    {intelligenceSource && (
      <UnassignedMeasurements
        key={quote.id}
        {...intelligenceSource}
        quoteId={quote.id}
        builder={{
          library: localLibrary,
          currency: effectiveCurrency,
          disabled: reviewCompleting || quote.status !== 'draft',
          onComponentAttached(component, rows) {
            // The builder owns these arrays. Merge the saved native result once,
            // including after a retry, so computeQuoteTotals sees it immediately.
            setComponents(previous => previous.some(c => c.id === component.id)
              ? previous.map(c => c.id === component.id ? component : c)
              : [...previous, component]);
            setEntries(previous => ({ ...previous, [component.id]: rows }));
          },
        }}
      />
    )}
    <section data-qc-ui="v2" data-qc-page="quote-builder" data-qc-phase={phase} data-qc-workspace-mode={workspaceMode} className="qb-workspace">
      <header className="qb-header">
        <div className="min-w-0">
          <Link href={`/${workspaceSlug}/quotes`} className="qb-back-link">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path strokeLinecap="round" strokeLinejoin="round" d="m14 7-5 5 5 5M9 12h11" /></svg>
            Quotes
          </Link>
          <p className="qb-eyebrow">Measurements &amp; pricing</p>
          <div className="qb-job-name">
            <QuoteNameEditor 
              quoteId={quote.id}
              customerName={quote.customer_name}
              jobName={quote.job_name}
            />
          </div>
        </div>
        <div className="qb-header-meta">
          {quote.status === 'draft' && (
            <>
              <CurrencySelector 
                quoteId={quote.id}
                currentCurrency={quote.currency}
                companyDefaultCurrency={companyDefaultCurrency}
                workspaceSlug={workspaceSlug}
              />
            </>
          )}
          <QcStatusBadge tone={quote.status === 'draft' ? 'neutral' : 'warning'}>
            {quote.status}
          </QcStatusBadge>
        </div>
      </header>

      {workspaceMode === 'advanced' && <QuoteJourneyContext
        digital={quote.entry_mode === 'digital'}
        hasMeasurements={Object.values(entries).some(items => items.length > 0) || Object.values(roofAreaEntries).some(items => items.length > 0)}
        pitchRelevant={tradeLabels.pitchRequired || !!tradeLabels.pitchOptional}
      />}

      {manualEntry && (
        <div className="qb-workspace-mode" role="group" aria-label="Quote builder view">
          <div>
            <span className="qb-guided-kicker">Workspace view</span>
            <strong>{workspaceMode === 'guided' ? 'Guided setup' : 'Advanced workspace'}</strong>
          </div>
          <div className="qb-workspace-mode-actions">
            <QcButton
              size="sm"
              variant={workspaceMode === 'guided' ? 'primary' : 'ghost'}
              aria-pressed={workspaceMode === 'guided'}
              onClick={() => { setWorkspaceMode('guided'); if (phase === 'components') setPhase('areas'); }}
            >
              Guided setup
            </QcButton>
            <QcButton
              size="sm"
              variant={workspaceMode === 'advanced' ? 'secondary' : 'ghost'}
              aria-pressed={workspaceMode === 'advanced'}
              onClick={() => setWorkspaceMode('advanced')}
            >
              Advanced workspace
            </QcButton>
          </div>
        </div>
      )}

      <div className="qb-context-tools">
      {canReplace&&components.some(c=>c.component_library_id)&&<div className="qb-tools"><QcButton variant="ghost" onClick={()=>setReplacementFor('')} disabled={reviewCompleting}>Change Smart Component</QcButton><p className="qc-help">Keep the measurements; change the product and pricing.</p></div>}
      {replacementFor!==null&&canReplace&&<ComponentReplacement quoteId={quote.id} collectionId={quote.component_collection_id} components={components} library={localLibrary} areas={roofAreas} initialId={replacementFor} onClose={()=>setReplacementFor(null)} onSaved={(component,rows)=>{setComponents(old=>old.map(c=>c.id===component.id?component:c));setEntries(old=>({...old,[component.id]:rows}));}}/>}
      {/* Edit Digital Take-off - always visible above Plans & Files (2026-07-06) */}
      {((hasExistingTakeoff || planUrl) && (
        <div className="qb-tools">
          <Link
            href={`/${workspaceSlug}/quotes/${quote.id}/takeoff`}
            className="qc-button" data-qc-component="C02" data-qc-variant="glass"
          >
            <svg aria-hidden="true" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
            {hasExistingTakeoff ? 'Edit Digital Take-off' : 'Use Digital Take-off'}
          </Link>
        </div>
      ))}

      {/* Files & Documents (Roof Plan + Supporting) */}
      <FilesManager 
        quoteId={quote.id}
        companyId={quote.company_id}
        workspaceSlug={workspaceSlug}
        planUrl={planUrl}
        planName={planName}
        supportingFiles={supportingFiles}
        hasExistingTakeoff={hasExistingTakeoff}
        linesImageUrl={linesImageUrl}
        planStoragePath={planStoragePath}
        allPlans={allPlans}
        isOverStorage={isOverStorage}
      />

      </div>

      {workspaceMode === 'guided' ? (
        <nav className="qb-guided-stage-nav" aria-label="Guided quote steps">
          {[
            { key: 'areas' as const, label: 'Work areas', description: 'Group the job and add measurements' },
            { key: 'extras' as const, label: 'Extras', description: 'Other items and services' },
            { key: 'review' as const, label: 'Review', description: 'Check pricing and continue' },
          ].map((step, index) => {
            const currentKey = phase === 'components' ? 'areas' : phase;
            return <button key={step.key} type="button" aria-current={currentKey === step.key ? 'step' : undefined}
              onClick={() => setPhase(step.key)} disabled={reviewCompleting}>
              <span className="qb-guided-stage-number">{index + 1}</span>
              <span><strong>{step.label}</strong><small>{step.description}</small></span>
            </button>;
          })}
        </nav>
      ) : (
        <QcWorkflowStepper steps={phases.map(step => ({ ...step, disabled: reviewCompleting }))} current={phase} onSelect={setPhase} />
      )}

      <div className={`qb-work-grid ${workspaceMode === 'guided' && (phase === 'areas' || phase === 'components') ? 'qb-work-grid--guided' : ''}`}>
        {phase !== 'review' && !(workspaceMode === 'guided' && (phase === 'areas' || phase === 'components')) && (
          <aside className="qb-totals-rail">
            <QcMoneySummary
              audience="internal"
              title="Current quote"
              rows={[
                { id: 'area', label: tradeLabels.areaSingularLabel, value: formatArea(totalRoofSqm, quote.measurement_system) },
                { id: 'materials', label: 'Item Cost', value: formatCurrency(totals.totalMaterials, effectiveCurrency) },
                { id: 'labour', label: 'Labour', value: formatCurrency(totals.totalLabour, effectiveCurrency) },
              ]}
              totalLabel="Quote total"
              total={formatCurrency(totals.grandTotal, effectiveCurrency)}
              note="Uses the saved margin settings. Check margins in Review before continuing."
            />
          </aside>
        )}
        <div className="qb-step-content">
          {!(workspaceMode === 'guided' && (phase === 'areas' || phase === 'components')) && <header className="qb-phase-heading">
            <p className="qb-eyebrow">{workspaceMode === 'guided' ? `Step ${phase === 'extras' ? 2 : 3} of 3` : `Step ${phases.findIndex(p => p.key === phase) + 1} of 4`}</p>
            <h2>{phases.find(p => p.key === phase)?.label}</h2>
            <p>{phaseHelp[phase]}</p>
          </header>}

      {process.env.NEXT_PUBLIC_MEASUREMENT_IMPORT_ENABLED === 'true' && workspaceMode === 'guided' && (phase === 'areas' || phase === 'components') && (
        <div className="mi-builder-entry">
          <Link href={`/${workspaceSlug}/quotes/${quote.id}/measurements/import`}>Upload a file or photo to import measurements</Link>
          <span>Photo, PDF, spreadsheet or typed – we read the lines, match them to your library, you confirm.</span>
        </div>
      )}
      {workspaceMode === 'guided' && (phase === 'areas' || phase === 'components') && (
        <GuidedQuoteSetup
          quote={quote}
          roofAreas={roofAreas}
          roofAreaEntries={roofAreaEntries}
          components={components}
          entries={entries}
          libraryComponents={localLibrary}
          collections={collections}
          defaultCollectionId={defaultCollectionId}
          onAddFromLibraryBatch={handleAddFromLibraryBatch}
          currency={effectiveCurrency}
          totals={{ totalMaterials: totals.totalMaterials, totalLabour: totals.totalLabour, grandTotal: totals.grandTotal }}
          onCreateArea={handleAddArea}
          onUpdateArea={handleUpdateArea}
          onToggleAreaLock={handleToggleLock}
          onAddAreaEntry={handleAddRoofAreaEntry}
          onRemoveAreaEntry={handleRemoveRoofAreaEntry}
          onRemoveArea={handleRemoveArea}
          onAddFromLibrary={handleAddFromLibrary}
          onCreateComponent={(areaId, type) => { setCreateCompForAreaId(areaId); setCreateCompType(type); setShowCreateComponentModal(true); }}
          onAddEntry={handleAddEntry}
          onUseRoofArea={handleUseRoofArea}
          onRemoveEntry={handleRemoveEntry}
          onRemoveComponent={handleRemoveComponent}
          onUpdateComponent={handleUpdateCompSettings}
          onMoveComponentsToArea={handleMoveComponentsToArea}
          onCombineEntries={handleCombineEntries}
          onSplitEntries={handleSplitEntries}
          sharedMeasurements={sharedMeasurements}
          onShareMeasurements={handleShareMeasurements}
          onRemoveShared={handleRemoveShared}
          onApplyShared={handleApplyShared}
          onContinue={() => setPhase('extras')}
        />
      )}

      {workspaceMode === 'advanced' && phase === 'areas' && (
        <div className="qb-stack">
          {roofAreas.map(area => (
            <RoofAreaCard
              key={area.id}
              area={area}
              entries={roofAreaEntries[area.id] ?? []}
              quote={quote}
              onUpdate={handleUpdateArea}
              onToggleLock={handleToggleLock}
              onAddEntry={handleAddRoofAreaEntry}
              onRemoveEntry={handleRemoveRoofAreaEntry}
              onRemove={handleRemoveArea}
            />
          ))}
          {/* Add-area input. (Previously hidden mid-Copilot-guide when an area
              was unconfirmed; Copilot removed, so it always shows now.) */}
          <div className="qc-surface qb-add-area" data-copilot="quote-add-area-row">
            <label htmlFor={newAreaId} className="qc-label">{roofAreas.length === 0 ? 'Name your first area' : 'Add another area'}</label>
            <div className="qb-inline-form">
            <QcInput
              id={newAreaId}
              value={newAreaLabel}
              onChange={e => setNewAreaLabel(e.target.value)}
              placeholder={tradeLabels.areaIsOptional ? tradeLabels.areaNamePlaceholder : 'e.g. Main Roof, Garage'}
              data-copilot="quote-area-name"
              className="qb-grow"
              inputMode="text"
              onKeyDown={e => { if (e.key === 'Enter') void handleAddArea(); }}
            />
            <QcButton
              onClick={() => void handleAddArea()}
              disabled={!newAreaLabel.trim()}
              data-copilot="quote-add-area"
              variant={roofAreas.length === 0 ? 'primary' : 'ghost'}
            >
              {tradeLabels.addAreaCta}
            </QcButton>
            </div>
            <p className="qc-help">{tradeLabels.areaIsOptional ? 'Areas are optional. You can also add components directly in the next step.' : 'Use a clear name such as Main Roof or Garage to reuse an area total. Already have a total? You can enter it directly in Components.'}</p>
          </div>
          <div className="qb-step-actions qb-step-actions-end">
            <QcButton
              onClick={() => setPhase('components')}
              disabled={!allAreasLocked}
              data-copilot="quote-next-components"
              variant="primary"
            >
              {allAreasLocked ? 'Next: Components →' : 'Confirm all areas to continue'}
            </QcButton>
          </div>
        </div>
      )}

      {workspaceMode === 'advanced' && phase === 'components' && (
        <div className="qb-stack" data-copilot="quote-components-phase">
          {/* Phase 8: quotes with no areas - show a flat component list.
              All components live at the quote level (quote_roof_area_id = NULL)
              rather than under an area. We show ALL components here regardless
              of type. This applies to both generic trades and roofing quotes
              where the user skipped area creation and went straight to components. */}
          {(roofAreas.length === 0 || wholeJobComps.length > 0) && (
            <div className="qc-surface qb-stack">
              <h3 className="qb-group-title">{roofAreas.length ? 'Whole job' : 'Components'}</h3>
              {(roofAreas.length ? wholeJobComps : components.filter(c => !c.quote_roof_area_id)).map((comp, idx) => (
                <ExpandableComponent
                  key={comp.id}
                  comp={comp}
                  assistantFocusRequest={assistantFocus?.id === comp.id ? assistantFocus.request : 0}
                  entries={entries[comp.id] ?? []}
                  roofAreas={roofAreas}
                  quote={quote}
                  currency={effectiveCurrency}
                  onAddEntry={handleAddEntry}
                  onRemoveEntry={handleRemoveEntry}
                  onRemove={handleRemoveComponent}
                  onUpdateSettings={handleUpdateCompSettings}
                  onCombineEntries={handleCombineEntries}
                  onSplitEntries={handleSplitEntries}
                  sharedMeasurements={sharedMeasurements}
                  onShareMeasurements={handleShareMeasurements}
                  onRemoveShared={handleRemoveShared}
                  onApplyShared={handleApplyShared}
                  copilotId={idx === 0 ? 'quote-first-component' : undefined}
                />
              ))}
              <AddFromLibrary
                library={localLibrary}
                onAdd={libId => handleAddFromLibrary(libId, null, 'main')}
                onCreateNew={() => { setCreateCompForAreaId(null); setCreateCompType('main'); setShowCreateComponentModal(true); }}
                copilotId="quote-add-from-library"
                measurementSystem={quote.measurement_system}
                collections={collections}
                defaultCollectionId={defaultCollectionId}
                onAddBatch={ids => handleAddFromLibraryBatch(ids, null, 'main')}
              />
            </div>
          )}
          {roofAreas.map((area, areaIdx) => {
            const areaComps = mainComps.filter(c => c.quote_roof_area_id === area.id);
            return (
              <div key={area.id} className="qc-surface qb-stack">
                <h3 className="qb-group-title">
                  {area.label}{' '}
                  <span className="qb-group-meta">
                    ({formatArea(area.computed_sqm ?? 0, quote.measurement_system)}
                    {area.calc_pitch_degrees ? ` @ ${area.calc_pitch_degrees}°` : ''})
                  </span>
                </h3>
                {areaComps.map((comp, compIdx) => (
                  <ExpandableComponent
                    key={comp.id}
                    comp={comp}
                    assistantFocusRequest={assistantFocus?.id === comp.id ? assistantFocus.request : 0}
                    entries={entries[comp.id] ?? []}
                    roofAreas={roofAreas}
                    roofArea={area}
                    quote={quote}
                    currency={effectiveCurrency}
                    onAddEntry={handleAddEntry}
                    onUseRoofArea={handleUseRoofArea}
                    onRemoveEntry={handleRemoveEntry}
                    onRemove={handleRemoveComponent}
                    onUpdateSettings={handleUpdateCompSettings}
                    onCombineEntries={handleCombineEntries}
                    onSplitEntries={handleSplitEntries}
                    sharedMeasurements={sharedMeasurements}
                    onShareMeasurements={handleShareMeasurements}
                    onRemoveShared={handleRemoveShared}
                    onApplyShared={handleApplyShared}
                    copilotId={areaIdx === 0 && compIdx === 0 ? 'quote-first-component' : undefined}
                  />
                ))}
                <AddFromLibrary
                  library={localLibrary.filter(c => c.component_type === 'main')}
                  onAdd={libId => handleAddFromLibrary(libId, area.id, 'main')}
                  onCreateNew={() => { setCreateCompForAreaId(area.id); setCreateCompType('main'); setShowCreateComponentModal(true); }}
                  copilotId={areaIdx === 0 ? 'quote-add-from-library' : undefined}
                  measurementSystem={quote.measurement_system}
                  collections={collections}
                  defaultCollectionId={defaultCollectionId}
                  onAddBatch={ids => handleAddFromLibraryBatch(ids, area.id, 'main')}
                />
              </div>
            );
          })}
          <div className="qb-step-actions">
            <QcButton
              onClick={() => setPhase('areas')}
              variant="ghost"
            >
              ← {tradeLabels.areaPluralLabel}
            </QcButton>
            <QcButton
              onClick={() => setPhase('extras')}
              data-copilot="quote-next-extras"
              variant="primary"
            >
              Next: Extras →
            </QcButton>
          </div>
        </div>
      )}

      {phase === 'extras' && (
        <div className="qb-stack" data-copilot="quote-extras-phase">
          <div className="qc-surface qb-stack">
            <h3 className="qb-group-title">Extras</h3>
            <QcNotice>
              Choose saved extras below, or create a Smart Component to reuse later. Fully custom lines are added in the customer quote editor after this builder.
            </QcNotice>
            {extraComps.map(comp => (
              <ExpandableComponent
                key={comp.id}
                comp={comp}
                assistantFocusRequest={assistantFocus?.id === comp.id ? assistantFocus.request : 0}
                entries={entries[comp.id] ?? []}
                roofAreas={roofAreas}
                quote={quote}
                currency={effectiveCurrency}
                onAddEntry={handleAddEntry}
                onRemoveEntry={handleRemoveEntry}
                onRemove={handleRemoveComponent}
                onUpdateSettings={handleUpdateCompSettings}
                onCombineEntries={handleCombineEntries}
                onSplitEntries={handleSplitEntries}
                sharedMeasurements={sharedMeasurements}
                onShareMeasurements={handleShareMeasurements}
                onRemoveShared={handleRemoveShared}
                onApplyShared={handleApplyShared}
              />
            ))}
            <AddFromLibrary
              library={localLibrary.filter(c => c.component_type === 'extra')}
              onAdd={libId => handleAddFromLibrary(libId, null, 'extra')}
              onCreateNew={() => { setCreateCompForAreaId(null); setCreateCompType('extra'); setShowCreateComponentModal(true); }}
              measurementSystem={quote.measurement_system}
              collections={collections}
              defaultCollectionId={defaultCollectionId}
              onAddBatch={ids => handleAddFromLibraryBatch(ids, null, 'extra')}
            />
          </div>
          <div className="qb-step-actions">
            <QcButton
              onClick={() => setPhase('components')}
              variant="ghost"
            >
              ← {workspaceMode === 'guided' ? 'Work areas' : 'Smart Components™'}
            </QcButton>
            <QcButton
              onClick={() => setPhase('review')}
              data-copilot="quote-next-review"
              variant="primary"
            >
              Next: Review →
            </QcButton>
          </div>
        </div>
      )}

      {phase === 'review' && (
        <div className="qb-stack" data-copilot="quote-review-phase">
          {roofAreas.map(area => {
            const areaComps = components.filter(c => c.quote_roof_area_id === area.id);
            return (
              <div key={area.id} className="qc-surface qb-review-card">
                <h3 className="qb-group-title">
                  {area.label} - {formatArea(area.computed_sqm ?? 0, quote.measurement_system)}
                </h3>
               {areaComps.length > 0 ? (
                  <ScrollIndicator className="qb-review-scroll" ariaLabel="Quote quantities and costs">
                  <table className="qb-review-table" role="table">
                    <thead role="rowgroup">
                      <tr role="row" className="text-left text-xs text-slate-500 border-b">
                        <th role="columnheader" scope="col" className="py-1 whitespace-nowrap">Component</th>
                        <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Entries</th>
                        <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Total Qty</th>
                        <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Item Cost</th>
                        <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Labour</th>
                        <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Total</th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup">
                      {areaComps.map(c => (
                        <tr role="row" key={c.id} className="border-b border-slate-100">
                          <td role="cell" className="py-1.5 whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Component</span><span className="qb-review-cell-value">
                            {c.name}{canReplace&&c.component_library_id&&<QcButton size="sm" variant="ghost" onClick={()=>setReplacementFor(c.id)} disabled={reviewCompleting}>Change</QcButton>}
                            {(c.is_rate_overridden || c.is_waste_overridden) && (
                              <span className="qb-override" title="Overridden from template default" aria-label="Overridden from template default"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="4" /></svg></span>
                            )}
                          </span></td>
                          <td role="cell" className="py-1.5 text-right whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Entries</span><span className="qb-review-cell-value">{(entries[c.id] ?? []).length}</span></td>
                          <td role="cell" className="py-1.5 text-right whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Total Qty</span><span className="qb-review-cell-value">
                            {formatPricedQuantity(c)}
                          </span></td>
                          <td role="cell" className="py-1.5 text-right whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Item Cost</span><span className="qb-review-cell-value">{formatCurrency(c.material_cost ?? 0, effectiveCurrency)}</span></td>
                          <td role="cell" className="py-1.5 text-right whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Labour</span><span className="qb-review-cell-value">{formatCurrency(c.labour_cost ?? 0, effectiveCurrency)}</span></td>
                          <td role="cell" className="py-1.5 text-right font-medium whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Total</span><span className="qb-review-cell-value">
                            {formatCurrency((c.material_cost ?? 0) + (c.labour_cost ?? 0), effectiveCurrency)}
                          </span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </ScrollIndicator>
                ) : (
                  <p className="qc-help">No components</p>
                )}
              </div>
            );
          })}

          {/* Whole-job items can coexist with area lines. Extras have their own table. */}
          {wholeJobComps.length > 0 && (
             <div className="qc-surface qb-review-card">
               <h3 className="qb-group-title">Quote items</h3>
                <ScrollIndicator className="qb-review-scroll" ariaLabel="Quote quantities and costs">
                <table className="qb-review-table" role="table">
                 <thead role="rowgroup">
                   <tr role="row" className="text-left text-xs text-slate-500 border-b">
                     <th role="columnheader" scope="col" className="py-1 whitespace-nowrap">Component</th>
                     <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Entries</th>
                     <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Total Qty</th>
                     <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Item Cost</th>
                     <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Labour</th>
                     <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Total</th>
                   </tr>
                 </thead>
                 <tbody role="rowgroup">
                   {wholeJobComps.map(c => (
                     <tr role="row" key={c.id} className="border-b border-slate-100">
                       <td role="cell" className="py-1.5 whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Component</span><span className="qb-review-cell-value">{c.name}{canReplace&&c.component_library_id&&<QcButton size="sm" variant="ghost" onClick={()=>setReplacementFor(c.id)} disabled={reviewCompleting}>Change</QcButton>}</span></td>
                       <td role="cell" className="py-1.5 text-right whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Entries</span><span className="qb-review-cell-value">{(entries[c.id] ?? []).length}</span></td>
                       <td role="cell" className="py-1.5 text-right whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Total Qty</span><span className="qb-review-cell-value">{formatPricedQuantity(c)}</span></td>
                       <td role="cell" className="py-1.5 text-right whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Item Cost</span><span className="qb-review-cell-value">{formatCurrency(c.material_cost ?? 0, effectiveCurrency)}</span></td>
                       <td role="cell" className="py-1.5 text-right whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Labour</span><span className="qb-review-cell-value">{formatCurrency(c.labour_cost ?? 0, effectiveCurrency)}</span></td>
                       <td role="cell" className="py-1.5 text-right font-medium whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Total</span><span className="qb-review-cell-value">{formatCurrency((c.material_cost ?? 0) + (c.labour_cost ?? 0), effectiveCurrency)}</span></td>
                     </tr>
                   ))}
                 </tbody>
               </table>
                </ScrollIndicator>
             </div>
          )}

          {extraComps.length > 0 && (
           <div className="qc-surface qb-review-card">
             <h3 className="qb-group-title">Extras</h3>
              <ScrollIndicator className="qb-review-scroll" ariaLabel="Quote quantities and costs">
              <table className="qb-review-table" role="table">
               <thead role="rowgroup">
                 <tr role="row" className="text-left text-xs text-slate-500 border-b">
                   <th role="columnheader" scope="col" className="py-1 whitespace-nowrap">Extra</th>
                   <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Entries</th>
                   <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Total Qty</th>
                   <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Item Cost</th>
                   <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Labour</th>
                   <th role="columnheader" scope="col" className="py-1 text-right whitespace-nowrap">Total</th>
                 </tr>
               </thead>
               <tbody role="rowgroup">
                 {extraComps.map(c => (
                   <tr role="row" key={c.id} className="border-b border-amber-100">
                     <td role="cell" className="py-1.5 whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Extra</span><span className="qb-review-cell-value">{c.name}{canReplace&&c.component_library_id&&<QcButton size="sm" variant="ghost" onClick={()=>setReplacementFor(c.id)} disabled={reviewCompleting}>Change</QcButton>}</span></td>
                     <td role="cell" className="py-1.5 text-right whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Entries</span><span className="qb-review-cell-value">{(entries[c.id] ?? []).length}</span></td>
                     <td role="cell" className="py-1.5 text-right whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Total Qty</span><span className="qb-review-cell-value">{formatPricedQuantity(c)}</span></td>
                     <td role="cell" className="py-1.5 text-right whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Item Cost</span><span className="qb-review-cell-value">{formatCurrency(c.material_cost ?? 0, effectiveCurrency)}</span></td>
                     <td role="cell" className="py-1.5 text-right whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Labour</span><span className="qb-review-cell-value">{formatCurrency(c.labour_cost ?? 0, effectiveCurrency)}</span></td>
                     <td role="cell" className="py-1.5 text-right font-medium whitespace-nowrap"><span className="qb-review-cell-label" aria-hidden="true">Total</span><span className="qb-review-cell-value">
                       {formatCurrency((c.material_cost ?? 0) + (c.labour_cost ?? 0), effectiveCurrency)}
                     </span></td>
                   </tr>
                 ))}
               </tbody>
             </table>
              </ScrollIndicator>
           </div>
          )}

          <div className="qb-review-grid">
          {/* Profit Margin Controls */}
          <div ref={marginSectionRef} tabIndex={-1} aria-label="Profit margins" className="qc-surface qb-margins qb-stack" data-copilot="quote-margins">
            <div>
              <h3 className="qb-group-title">Profit margins</h3>
              <p className="qc-help">Adjust your margins here. Both completion options save these settings. You can also adjust margins in the customer quote editor.</p>
            </div>

            <fieldset disabled={reviewCompleting || marginSaving} className="qrc-margin-inputs grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4" aria-label="Margin settings">
              {/* Material Margin */}
              <div className="qb-margin-field">
                <label className="qc-check-label">
                  <input
                    type="checkbox"
                    checked={materialMarginEnabled}
                    onChange={(e) => setMaterialMarginEnabled(e.target.checked)}
                    className="qc-check"
                  />
                  <span className="qc-label">Item Cost Margin</span>
                </label>
                <div className="qb-percent-input">
                  <QcInput
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    id={materialMarginId}
                    aria-label="Item Cost Margin percentage"
                    value={materialMarginPercent}
                    onChange={(e) => setMaterialMarginPercent(e.target.value)}
                    disabled={!materialMarginEnabled}
                    className="qb-full-width"
                    inputMode="decimal"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">%</span>
                </div>
                {materialMarginEnabled && (
                  <p className="qc-help qb-margin-preview">
                    +{formatCurrency(totals.totalMaterials * (parseFloat(materialMarginPercent) || 0) / 100, effectiveCurrency)} profit
                  </p>
                )}
              </div>

              {/* Labor Margin */}
              <div className="qb-margin-field">
                <label className="qc-check-label">
                  <input
                    type="checkbox"
                    checked={laborMarginEnabled}
                    onChange={(e) => setLaborMarginEnabled(e.target.checked)}
                    className="qc-check"
                  />
                  <span className="qc-label">Labour Margin</span>
                </label>
                <div className="qb-percent-input">
                  <QcInput
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    id={labourMarginId}
                    aria-label="Labour Margin percentage"
                    value={laborMarginPercent}
                    onChange={(e) => setLaborMarginPercent(e.target.value)}
                    disabled={!laborMarginEnabled}
                    className="qb-full-width"
                    inputMode="decimal"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 font-medium">%</span>
                </div>
                {laborMarginEnabled && (
                  <p className="qc-help qb-margin-preview">
                    +{formatCurrency(totals.totalLabour * (parseFloat(laborMarginPercent) || 0) / 100, effectiveCurrency)} profit
                  </p>
                )}
              </div>
            </fieldset>

            <div className="qc-notice">
              <p className="qc-help">
                <strong>Customer visibility:</strong> Choose what customers see in the customer quote editor. Review the customer document before sending.
              </p>
            </div>
          </div>

          <div className="qc-surface qb-review-totals">
            <h3 className="qb-group-title">Quote breakdown</h3>
            <p className="qc-help">Margin previews reflect your entries. Tax and grand total below use saved margins until you save this pricing.</p>
            <div className="flex justify-between text-sm">
              <span>Total Item Cost</span>
              <span>{formatCurrency(totals.totalMaterials, effectiveCurrency)}</span>
            </div>
            {materialMarginEnabled && parseFloat(materialMarginPercent) > 0 && (
              <div className="flex justify-between text-sm text-emerald-600 font-medium">
                <span className="ml-4 text-xs">+ Item Cost Margin ({materialMarginPercent}%)</span>
                <span>+{formatCurrency(totals.totalMaterials * parseFloat(materialMarginPercent) / 100, effectiveCurrency)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm">
              <span>Total Labour</span>
              <span>{formatCurrency(totals.totalLabour, effectiveCurrency)}</span>
            </div>
            {laborMarginEnabled && parseFloat(laborMarginPercent) > 0 && (
              <div className="flex justify-between text-sm text-emerald-600 font-medium">
                <span className="ml-4 text-xs">+ Labour Margin ({laborMarginPercent}%)</span>
                <span>+{formatCurrency(totals.totalLabour * parseFloat(laborMarginPercent) / 100, effectiveCurrency)}</span>
              </div>
            )}
            {((materialMarginEnabled && parseFloat(materialMarginPercent) > 0) || (laborMarginEnabled && parseFloat(laborMarginPercent) > 0)) && (
              <div className="flex justify-between text-sm font-semibold text-emerald-600 border-t border-emerald-100 pt-2">
                <span>Total Margin</span>
                <span>+{formatCurrency(
                  (materialMarginEnabled ? totals.totalMaterials * parseFloat(materialMarginPercent || '0') / 100 : 0) +
                  (laborMarginEnabled ? totals.totalLabour * parseFloat(laborMarginPercent || '0') / 100 : 0),
                  effectiveCurrency
                )}</span>
              </div>
            )}
            <div className="flex justify-between text-sm border-t pt-2">
              <span>Subtotal</span>
              <span>{formatCurrency(
                totals.totalMaterials + totals.totalLabour +
                (materialMarginEnabled ? totals.totalMaterials * parseFloat(materialMarginPercent || '0') / 100 : 0) +
                (laborMarginEnabled ? totals.totalLabour * parseFloat(laborMarginPercent || '0') / 100 : 0),
                effectiveCurrency
              )}</span>
            </div>
            {totals.tax > 0 && (
              <div className="flex justify-between text-sm">
                <span>Tax ({quote.tax_rate}%)</span>
                <span>{formatCurrency(totals.tax, effectiveCurrency)}</span>
              </div>
            )}
            <div className="flex justify-between text-lg font-bold border-t pt-2">
              <span>Grand Total</span>
              <span>{formatCurrency(totals.grandTotal, effectiveCurrency)}</span>
            </div>
          </div>
          </div>
          <p className="qc-help">A dot marks a value overridden from its template default.</p>
          {/* Both completion choices retain the existing no-area/no-component policy. */}
          <ConfirmQuoteButton
            key={quote.id}
            quoteId={quote.id}
            workspaceSlug={workspaceSlug}
            quoteStatus={quote.status}
            onBeforeSubmit={handleSaveMargins}
            onPendingChange={setReviewCompleting}
            onConfirmed={() => setQuote(current => ({ ...current, status: 'confirmed' }))}
            onReviewMargins={() => {
              marginSectionRef.current?.focus({ preventScroll: true });
              marginSectionRef.current?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
            }}
          />
          <div className="qb-step-actions">
            <QcButton onClick={() => setPhase('extras')} variant="ghost" disabled={reviewCompleting}>
              ← Back to Extras
            </QcButton>
          </div>
        </div>
      )}
        </div>
      </div>
    </section>
    {feedback}
    <ConfirmModal
      appearance="v2"
      open={showEmptyQuoteGuard !== null}
      title={showEmptyQuoteGuard === 'no-main-components' ? 'Add at least one component' : `Add at least one ${tradeLabels.areaSingularLabel.toLowerCase()}`}
      description={
        showEmptyQuoteGuard === 'no-main-components'
          ? `Your quote has a ${tradeLabels.areaSingularLabel.toLowerCase()} but no main components yet. Add at least one component before saving the quote.`
          : tradeLabels.emptyAreaGuardMessage
      }
      confirmLabel="OK, take me there"
      cancelLabel="Stay here"
      destructive={false}
      onCancel={() => setShowEmptyQuoteGuard(null)}
      onConfirm={() => {
        // Bounce to the right step: if there's no area at all we go to
        // Roof Areas; if there's an area but no main components, we go
        // straight to the Components phase where they pick from the
        // library.
        const target = showEmptyQuoteGuard === 'no-main-components' ? 'components' : 'areas';
        setShowEmptyQuoteGuard(null);
        setPhase(target);
      }}
    />
    <ConfirmModal
      appearance="v2"
      open={areaPendingDelete !== null}
      title={`Remove ${tradeLabels.areaSingularLabel.toLowerCase()}`}
      description={
        areaPendingDelete
          ? `Remove "${areaPendingDelete.label}"? Every component attached to this area (and their entries, customer-quote lines, and labor-sheet lines) will also be deleted. This cannot be undone.`
          : ''
      }
      confirmLabel="Remove area + components"
      pendingLabel="Removing..."
      pending={areaDeleting}
      onCancel={() => { if (!areaDeleting) setAreaPendingDelete(null); }}
      onConfirm={confirmRemoveArea}
    />
    {showCreateComponentModal && (
      <CreateSmartComponentModal
        appearance="v2"
        measurementSystem={companyMeasurementSystem}
        defaultTrade={companyDefaultTrade}
        defaultComponentType={createCompType}
        collections={collections}
        onCreated={handleComponentCreated}
        onClose={() => setShowCreateComponentModal(false)}
      />
    )}
    </>
  );
}
