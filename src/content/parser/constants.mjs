/**
 * Shared constants for filename parsing and metadata generation.
 *
 * All regexes are UTF-8/CJK aware and deliberately conservative: unusual
 * filenames are flagged rather than silently coerced into a shape.
 */

export const MD_EXTENSION = '.md';
export const SOURCE_SEPARATOR = '--';
export const HEADLINE_SEPARATORS = Object.freeze(['：', '｜']);
export const YEAR_MIN = 2000;
export const YEAR_MAX = 2100;
export const MAX_FILENAME_LENGTH = 80;
export const MAX_TITLE_LENGTH = 120;
export const MAX_SOURCE_LENGTH = 40;

/** Separator between year token and headline in "2026 抖音..." / "2026官方...". */
export const YEAR_HEADLINE_GAP = /^\s*/u;
