// Kept apart from util.ts (which loads DOMPurify and marked for the browser) so tests can load it.
// An image in an answer loads only from this server, data: or blob: (review 4 #3); anything else is remote.
export function remoteSrc(src: string): boolean {
  const v = src.trim();
  if (/^(data:image\/|blob:)/i.test(v)) return false;
  return v.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(v) || /^\\/.test(v);
}
