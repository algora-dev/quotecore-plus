/** The prefix is reserved for a server-generated reviewed Intelligence receipt.
 * Ordinary file names are untrusted and must never enter that dispatch path. */
export const REVIEWED_SOURCE_PREFIX = 'Intelligence candidate ';
export function isReviewedSource(name: string): boolean { return name.startsWith(REVIEWED_SOURCE_PREFIX); }
export function ordinaryImportSourceName(name: string): string {
  return (isReviewedSource(name) ? `File: ${name}` : name).slice(0, 180);
}
