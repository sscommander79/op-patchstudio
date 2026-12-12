import { CheckerError } from './types';
/** Apply the same policy to archive entries and patch.json references. */
export function canonicalPath(raw: string): string {
  const normalized = raw.replace(/\\/g, '/').normalize('NFC');
  const parts = normalized.split('/');
  if (
    !normalized ||
    normalized.startsWith('/') ||
    /^[a-z]:/i.test(normalized) ||
    parts.includes('..') ||
    Array.from(normalized).some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    throw new CheckerError(
      'unsafe-path',
      'Absolute paths, traversal and control characters are not allowed.',
    );
  const path = parts.filter((part) => part !== '' && part !== '.').join('/');
  if (!path) throw new CheckerError('unsafe-path', 'Entry path is empty.');
  return path;
}
/** Caseless comparison includes Unicode expansions (e.g. sharp s) and final sigma.
 * Preserve dotless i, whose uppercase expansion would otherwise conflate distinct names.
 */
export function collisionKey(path: string): string {
  return Array.from(path, (character) =>
    character === '\u0131' ? character : character.toLowerCase().toUpperCase().toLowerCase(),
  )
    .join('')
    .normalize('NFC');
}
