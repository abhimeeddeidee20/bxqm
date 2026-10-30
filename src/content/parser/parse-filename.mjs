/**
 * Unified filename parser for the repository's Markdown corpus.
 *
 * Canonical shape:
 *   <year>[ ]<column-tag>[：｜]<title>--<source>.md
 *
 * Deviating shapes (implicit separators, embedded domains, instruction-like
 * payloads, exotic glyphs) are parsed as far as possible and returned with
 * explicit anomaly flags, never silently dropped or normalized away.
 */

import {
  COLUMN_LABEL_RE,
  DOUYIN_IMPLICIT_RE,
  EXOTIC_GLYPH_RE,
  HEADLINE_SEPARATORS,
  IMPLICIT_COLUMN_TAGS,
  INSTRUCTION_TEXT_RE,
  MD_EXTENSION,
  MAX_FILENAME_LENGTH,
  MAX_SOURCE_LENGTH,
  MAX_TITLE_LENGTH,
  NAME_ANOMALY_FLAGS,
  OFFICIAL_IMPLICIT_RE,
  OUTSIDE_SAFE_UNICODE_RE,
  SOURCE_SEPARATOR,
  SOURCE_SUFFIX_RE,
  DOMAIN_IN_NAME_RE,
  YEAR_MAX,
  YEAR_MIN,
} from './constants.mjs';

const NAME_ANOMALY_SET = new Set(NAME_ANOMALY_FLAGS);

function addFlag(flags, flag) {
  if (NAME_ANOMALY_SET.has(flag)) flags.add(flag);
}

/** Trim leading/trailing whitespace and zero-width characters from a field. */
export function cleanField(value) {
  return String(value ?? '')
    .replace(/^[\s\u200b-\u200f\ufeff\u00ad]+|[\s\u200b-\u200f\ufeff\u00ad]+$/gu, '')
    .trim();
}

/**
 * Inspect a filename for suspicious characters and structural hazards.
 * Returns a sorted, deduplicated list of stable anomaly identifiers.
 */
export function detectNameAnomalies(filename) {
  if (typeof filename !== 'string' || filename.length === 0) {
    throw new TypeError('detectNameAnomalies expects a non-empty filename');
  }
  const flags = new Set();
  const hasExt = filename.endsWith(MD_EXTENSION);
  const basename = hasExt ? filename.slice(0, -MD_EXTENSION.length) : filename;

  if (!hasExt) addFlag(flags, 'missing-md-extension');
  if (basename.length > MAX_FILENAME_LENGTH) addFlag(flags, 'overlong-name');
  if (/\s/u.test(basename)) addFlag(flags, 'embedded-whitespace');
  if (/[\u200b-\u200f\ufeff\u00ad]/u.test(basename)) addFlag(flags, 'invisible-char');
  if (/[\u0300-\u036f]/u.test(basename)) addFlag(flags, 'combining-mark');
  if (/[\u{1d400}-\u{1d7ff}]/u.test(basename)) addFlag(flags, 'math-alphanumeric');
  if (EXOTIC_GLYPH_RE.test(basename) || OUTSIDE_SAFE_UNICODE_RE.test(basename)) {
    addFlag(flags, 'emoji-or-exotic-glyph');
  }
  if (/[\x00-\x1f\x7f]/u.test(basename)) addFlag(flags, 'control-char');
  if (DOMAIN_IN_NAME_RE.test(basename)) addFlag(flags, 'domain-in-filename');
  if (INSTRUCTION_TEXT_RE.test(basename)) addFlag(flags, 'instruction-like-text');

  const sepCount = basename.split(SOURCE_SEPARATOR).length - 1;
  if (sepCount === 0) addFlag(flags, 'missing-source-separator');
  if (sepCount > 1) addFlag(flags, 'multiple-source-separators');

  const yearMatch = /^(\d{4})/.exec(basename);
  if (!yearMatch) addFlag(flags, 'missing-year');
  else {
    const year = Number(yearMatch[1]);
    if (year < YEAR_MIN || year > YEAR_MAX) addFlag(flags, 'invalid-year');
  }

  const headPart = sepCount > 0 ? basename.slice(0, basename.lastIndexOf(SOURCE_SEPARATOR)) : basename;
  const sourceSuffix = sepCount > 0 ? basename.slice(basename.lastIndexOf(SOURCE_SEPARATOR) + SOURCE_SEPARATOR.length) : '';
  if (sepCount > 0 && !cleanField(sourceSuffix)) addFlag(flags, 'missing-source-suffix');
  else if (sepCount > 0 && !SOURCE_SUFFIX_RE.test(cleanField(sourceSuffix))) addFlag(flags, 'invalid-source-suffix');
  if (sepCount > 0 && cleanField(sourceSuffix).length > MAX_SOURCE_LENGTH) addFlag(flags, 'invalid-source-suffix');

  const sepChars = HEADLINE_SEPARATORS.filter((s) => headPart.includes(s));
  if (sepChars.length > 1) addFlag(flags, 'missing-headline-separator');
  if (sepChars.length === 0) addFlag(flags, 'implicit-headline-separator');

  return [...flags].sort((a, b) => a.localeCompare(b, 'en'));
}

/** Extract leading 4-digit year as a string, or '' when absent. */
export function extractYear(basename) {
  const m = /^(\d{4})/.exec(basename);
  return m ? m[1] : '';
}

/** Normalize a topic into a collision key for near-duplicate detection. */
