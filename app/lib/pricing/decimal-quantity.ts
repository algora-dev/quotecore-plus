/** Exact arithmetic for decimal quantities at purchasing/count boundaries.
 * Number inputs are interpreted as their shortest round-trip decimal strings,
 * NOT as an assertion of measurement accuracy. Aggregate persisted entries
 * before computing pack counts; never epsilon-snap a genuine excess away.
 * Internal integer arithmetic avoids binary quotient errors and new dependencies.
 */
type Decimal = { coefficient: bigint; exponent: number };
function decimal(value: number): Decimal {
  if (!Number.isFinite(value)) throw new RangeError('Quantity must be finite');
  const [mantissa, exponent = '0'] = value.toString().split(/[eE]/);
  const [whole, fraction = ''] = mantissa.split('.');
  return { coefficient: BigInt(whole + fraction), exponent: Number(exponent) - fraction.length };
}
const power = (n: number) => BigInt(10) ** BigInt(n);
function multiply(a: Decimal, b: Decimal): Decimal {
  return { coefficient: a.coefficient * b.coefficient, exponent: a.exponent + b.exponent };
}
function add(a: Decimal, b: Decimal): Decimal {
  const exponent = Math.min(a.exponent, b.exponent);
  return { coefficient: a.coefficient * power(a.exponent - exponent) + b.coefficient * power(b.exponent - exponent), exponent };
}
function ratio(a: Decimal, b: Decimal): [bigint, bigint] {
  if (a.coefficient < BigInt(0) || b.coefficient <= BigInt(0)) throw new RangeError('Invalid quantity ratio');
  const shift = a.exponent - b.exponent;
  return shift >= 0 ? [a.coefficient * power(shift), b.coefficient] : [a.coefficient, b.coefficient * power(-shift)];
}
function safeCount(value: bigint): number {
  if (value < BigInt(0) || value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Purchasing count exceeds safe precision');
  return Number(value);
}
/** Exact ceil of the decimal operands, including an exact boundary. */
export function decimalPackCount(quantity: number, capacity: number): number {
  const [n, d] = ratio(decimal(quantity), decimal(capacity));
  return safeCount((n + d - BigInt(1)) / d);
}
/** Strict next multiple, including when the value is already an exact multiple. */
export function decimalNextIncrement(value: number, increment: number): number {
  const [n, d] = ratio(decimal(value), decimal(increment));
  if (!Number.isSafeInteger(increment) || increment <= 0) throw new RangeError('Invalid count increment');
  return safeCount((n / d + BigInt(1)) * BigInt(increment));
}
/** Evaluate length / spacing × (100 + allowance) / 100 without intermediate
 * floating division or multiplication. Preserve the existing strict-next rule. */
export function decimalSpacingCount(length: number, spacing: number, allowance: number, increment: number): number {
  if (!Number.isSafeInteger(increment) || increment <= 0) throw new RangeError('Invalid count increment');
  const numerator = multiply(decimal(length), add(decimal(100), decimal(allowance)));
  const denominator = multiply(multiply(decimal(spacing), decimal(100)), decimal(increment));
  const [n, d] = ratio(numerator, denominator);
  return safeCount((n / d + BigInt(1)) * BigInt(increment));
}
/** Exact sum of persisted decimal entries. Reject an aggregate that cannot be
 * round-tripped as a Number rather than silently dropping a purchasing unit.
 * Do not use on raw unrounded geometry; first apply the native storage policy. */
export function sumDecimalQuantities(values: readonly number[]): number {
  const result = values.reduce((sum, value) => add(sum, decimal(value)), decimal(0));
  const value = Number(`${result.coefficient}e${result.exponent}`);
  const roundTrip = decimal(value);
  if (add(result, { ...roundTrip, coefficient: -roundTrip.coefficient }).coefficient !== BigInt(0)) {
    throw new RangeError('Aggregate quantity exceeds decimal precision');
  }
  return value;
}

/** One decimal evaluation, then one conversion to the native number API.
 * Does not snap an already approximate geometric measurement to a boundary. */
function toFiniteNumber(value: Decimal): number {
  const result = Number(`${value.coefficient}e${value.exponent}`);
  if (!Number.isFinite(result) || (result === 0 && value.coefficient !== BigInt(0))) throw new RangeError('Quantity exceeds numeric range');
  return result;
}
export function decimalProduct(a: number, b: number): number {
  return toFiniteNumber(multiply(decimal(a), decimal(b)));
}
export function decimalAdd(a: number, b: number): number {
  return toFiniteNumber(add(decimal(a), decimal(b)));
}
export function decimalPercentAllowance(value: number, percent: number): number {
  const result = multiply(decimal(value), add(decimal(100), decimal(percent)));
  return toFiniteNumber({...result, exponent: result.exponent - 2});
}
/** Area in m², effective width in mm, capacity in lineal metres.
 * Divide the original decimal operands together, not an approximate lm value. */
export function decimalCoverPackCount(areaM2: number, widthMm: number, capacityM: number): number {
  if (!Number.isFinite(widthMm) || widthMm <= 0 || !Number.isFinite(capacityM) || capacityM <= 0) throw new RangeError('Invalid cover purchasing configuration');
  const [n,d] = ratio(multiply(decimal(areaM2), decimal(1000)), multiply(decimal(widthMm), decimal(capacityM)));
  return safeCount((n + d - BigInt(1)) / d);
}
