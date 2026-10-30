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
export function normalizeTopic(topic) {
  return String(topic ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u200b-\u200f\ufeff]+/gu, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/(app|apk|官网|官方网站|下载|安装|入口|最新版|官方|正版|手机版|安卓|苹果|ios|v\d+(\.\d+)*)/gu, '');
}

/**
 * Split the headline portion into { columnTag, title, separator, inferred }.
 * Handles explicit "：" / "｜" separators and the two implicit families
 * ("2026 抖音<tag><topic>" and "2026官方/科普<tag><topic>").
 */
function splitHeadline(headPart) {
  const explicitIdx = headPart.search(/[：｜]/u);
  if (explicitIdx > 0) {
    const separator = headPart[explicitIdx];
    const columnTag = cleanField(headPart.slice(0, explicitIdx));
    const title = cleanField(headPart.slice(explicitIdx + 1));
    return { columnTag, title, separator, inferred: false };
  }
  if (explicitIdx === 0) {
    return { columnTag: '', title: cleanField(headPart.slice(1)), separator: headPart[0], inferred: false };
  }

  // Implicit family 1: "2026 抖音<column><topic>"
  const douyin = DOUYIN_IMPLICIT_RE.exec(headPart);
  if (douyin) {
    const remainder = headPart.slice(douyin[0].length);
    const tag = IMPLICIT_COLUMN_TAGS.find((candidate) => remainder.startsWith(candidate)) || '';
    const title = tag ? remainder.slice(tag.length) : remainder;
    return {
      columnTag: cleanField(`抖音${tag}`),
      title: cleanField(title),
      separator: '',
      inferred: true,
    };
  }

  // Implicit family 2: "2026官方/科普<column><topic>"
  const official = OFFICIAL_IMPLICIT_RE.exec(headPart);
  if (official) {
    const remainder = headPart.slice(official[0].length);
    const tag = IMPLICIT_COLUMN_TAGS.find((candidate) => remainder.startsWith(candidate)) || '';
    const title = tag ? remainder.slice(tag.length) : remainder;
    return {
      columnTag: cleanField(`${official[2]}${tag}`),
      title: cleanField(title),
      separator: '',
      inferred: true,
    };
  }

  // Generic implicit tag: "2026<column><topic>" where a known column keyword follows.
  const yearLen = extractYear(headPart).length;
  const afterYear = headPart.slice(yearLen).replace(/^\s+/u, '');
  const tagMatch = COLUMN_LABEL_RE.exec(afterYear);
  if (tagMatch) {
    return {
      columnTag: cleanField(tagMatch[0]),
      title: cleanField(afterYear.slice(tagMatch[0].length)),
      separator: '',
      inferred: true,
    };
  }

  return {
    columnTag: cleanField(afterYear.slice(0, 4)),
    title: cleanField(afterYear.slice(4)),
    separator: '',
    inferred: true,
  };
}

/**
 * Parse a Markdown filename into structured metadata.
 *
 * @param {string} filename - basename including `.md` (path segments are rejected)
 * @returns {{
 *   filename: string, basename: string, year: string, columnTag: string,
 *   title: string, sourceSuffix: string, separator: string,
 *   headlineInferred: boolean, headlinePrefix: string, topic: string,
 *   category: string, normalizedTopic: string, nameAnomalies: string[],
 *   hasAnomalies: boolean
 * }}
 */
export function parseFilename(filename) {
  if (typeof filename !== 'string' || !filename) {
    throw new TypeError('parseFilename expects a non-empty filename string');
  }
  if (filename.includes('/') || filename.includes('\\') || filename === '.' || filename === '..') {
    throw new TypeError('parseFilename expects a basename without path separators');
  }

  const basename = filename.endsWith(MD_EXTENSION)
    ? filename.slice(0, -MD_EXTENSION.length)
    : filename;
  const sepIndex = basename.lastIndexOf(SOURCE_SEPARATOR);
  const hasSource = sepIndex > 0;
  const headPart = hasSource ? basename.slice(0, sepIndex) : basename;
  const sourceSuffix = hasSource ? cleanField(basename.slice(sepIndex + SOURCE_SEPARATOR.length)) : '';
  const year = extractYear(basename);
  const { columnTag, title, separator, inferred } = splitHeadline(headPart);

  const nameAnomalies = detectNameAnomalies(filename);
  if (title.length > MAX_TITLE_LENGTH) nameAnomalies.push('overlong-title');
  if (!columnTag) nameAnomalies.push('missing-column-tag');
  if (!title) nameAnomalies.push('missing-title');
  const uniqueAnomalies = [...new Set(nameAnomalies)].sort((a, b) => a.localeCompare(b, 'en'));

  return {
    filename,
    basename,
    year,
    columnTag,
    title,
    sourceSuffix,
    separator,
    headlineInferred: inferred,
    // Backwards-compatible aliases for inventory-root-md consumers.
    headlinePrefix: columnTag,
    topic: title,
    category: classifyNameCategory(basename),
    normalizedTopic: normalizeTopic(title),
    nameAnomalies: uniqueAnomalies,
    hasAnomalies: uniqueAnomalies.length > 0,
  };
}

/** Coarse headline-family classification inherited from the baseline inventory. */
const CATEGORY_RULES = [
  { category: '抖音通报体', match: /^20\d\d\s*抖音/u },
  { category: '秒懂科普体', match: /^20\d\d\s*秒懂/u },
  { category: '官方汇编体', match: /^20\d\d\s*(?:官方|科普|专业)/u },
  {
    category: '案例解读体',
    match: /^20\d\d\s*(?:案例剖析|百科大全|爆点|变化解读|财经洞察|财经析理|财经专栏|场景遥瞻|境况|前景|发展研判|内核|内里|估值|事态复盘|内情)/u,
  },
  {
    category: '榜单导览体',
    match: /^20\d\d\s*(?:第一|必看|今日|本月|热榜|严选|优选|优质|名家|全面|前沿|全景|精选)/u,
  },
  { category: '泛资讯体', match: /^20\d\d/u },
  { category: '未分类', match: /^/u },
];

export function classifyNameCategory(basename) {
  for (const rule of CATEGORY_RULES) {
    if (rule.match.test(basename)) return rule.category;
  }
  return '未分类';
}
