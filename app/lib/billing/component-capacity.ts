/** Custom billing is the only Smart Component cap. A capacity snapshot is not a reservation. */
export type ComponentCapacity = { used: number; limit: number | null };
export function parseComponentCapacity(value: unknown): ComponentCapacity {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Component capacity unavailable');
  const { used, limit } = value as Record<string, unknown>;
  if (typeof used !== 'number' || !Number.isSafeInteger(used) || used < 0 ||
      (limit !== null && (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit <= 0 || limit > 2147483647))) {
    throw Error('Component capacity unavailable');
  }
  return { used, limit };
}
export function hasComponentCapacity(capacity: ComponentCapacity, count = 1): boolean {
  if (!Number.isSafeInteger(count) || count < 1) throw Error('Invalid component quantity');
  return capacity.limit === null || count <= capacity.limit - capacity.used;
}
/** Read the same authority used by the database write trigger; errors never mean unlimited. */
export async function readComponentCapacity(client: {rpc: (name: string, args: {p_company_id: string}) => PromiseLike<{data: unknown; error: unknown}>}, companyId: string): Promise<ComponentCapacity> {
  const result = await client.rpc('custom_component_capacity', {p_company_id: companyId});
  if (result.error) throw Error('Component capacity unavailable');
  return parseComponentCapacity(result.data);
}
export function componentCapacityError(error: {code?: string} | null | undefined): 'quota_reached' | 'unavailable' | null {
  return error?.code === 'P0010' ? 'quota_reached' : error?.code === 'QCC01' ? 'unavailable' : null;
}
