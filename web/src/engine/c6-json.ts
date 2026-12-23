const encoder = new TextEncoder();
export function canonicalC6Json(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalC6Json).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalC6Json(object[k])}`)
    .join(',')}}`;
}
export async function c6SourceHash(source: string) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(source)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
