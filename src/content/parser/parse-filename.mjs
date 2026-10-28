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
