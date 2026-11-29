/** Shared builder-summary calculation. Input selection (margin toggles, line
 * eligibility, legacy tax handling) stays explicit in each caller until owner
 * approved policy reconciliation. Does not define the customer document total. */
import { computeQuoteTotals,type QuoteComponent,type QuoteContext } from './engine';
import { computeTaxLines,type QuoteTaxRow } from '../taxes/types';
type Costs=Pick<QuoteComponent,'materialCost'|'labourCost'>;
type Tax=Pick<QuoteTaxRow,'id'|'name'|'rate_percent'|'include_in_quote'|'include_in_labor'>;
export function computeBuilderSummary(costs:readonly Costs[],context:QuoteContext,customLinesTotal:number,taxes:Tax[]){
 const totals=computeQuoteTotals(costs,context);
 const adjustedSubtotal=totals.subtotalWithMargins+customLinesTotal;
 const {lines:taxLines,total:adjustedTax}=computeTaxLines(taxes,adjustedSubtotal,'quote');
 return {totals,customLinesTotal,adjustedSubtotal,taxLines,adjustedTax,adjustedGrandTotal:adjustedSubtotal+adjustedTax};
}
