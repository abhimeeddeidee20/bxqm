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

/** Explicit headline separators with optional surrounding whitespace. */
export const EXPLICIT_HEADLINE_RE = /^([^：｜]+?)[：｜]\s*(.*)$/su;

/** Implicit headline shapes: "2026 抖音<tag><topic>" and "2026<tag><topic>". */
export const DOUYIN_IMPLICIT_RE = /^(\d{4})\s*抖音(?=.{2,})/u;
export const OFFICIAL_IMPLICIT_RE = /^(\d{4})(官方|科普)(?=.{2,})/u;

/** Known column-tag prefixes used for implicit headline splitting. */
export const IMPLICIT_COLUMN_TAGS = Object.freeze([
  '官方一览概要', '官方总览汇编', '官方核心一览', '官方科普一览',
  '官方统一总览', '官方要览辑要', '科普优选榜', '科普典型名单',
  '科普发布汇编', '科普名录概览', '科普官方排行', '科普提要名录',
  '科普百佳榜', '科普精选汇编', '专项简报', '官方告知', '官方简报',
  '官方口径', '政策研判', '整改通知', '核心提示', '重点通知',
]);

/** Leading tags that identify a column label even without a separator. */
export const COLUMN_LABEL_RE = /^(?:[\p{L}]{2,8}?)(?=(?:榜单|速览|必看|指南|手册|攻略|教程|技巧|方法|科普|常识|知识|盘点|汇编|总览|一览|剖析|复盘|解读|解析|研判|洞察|观察|要闻|快讯|简报|通知|函告|定稿|公告|专栏|测评|推荐|清单|图鉴|名录|论坛|讲堂|视角|点评|指导|参考|必读|问答|大全|新手册|新指南|新资讯|新知识|新常识))/u;

/** Requirements for a trustworthy source suffix. */
export const SOURCE_SUFFIX_RE = /^[\p{L}\p{N}·]{2,40}$/u;

/** Instruction-like text embedded in a filename (prompt-injection artifact). */
export const INSTRUCTION_TEXT_RE = /(下面全部|直接复制保存|无重复|一行一词|严格以)/u;

/** Domain expressions embedded in a filename. */
export const DOMAIN_IN_NAME_RE = /\.(cc|vip|com|net|top|xyz)\b/iu;

/** Emoji and exotic glyphs that must be preserved verbatim but flagged. */
export const EXOTIC_GLYPH_RE = /[👇✅📢💰💵⚖️🎯]/u;
export const OUTSIDE_SAFE_UNICODE_RE = /[^\u0000-\u007f\u00a0-\u024f\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef：｜「」【】·]/u;

/** Anomaly flag vocabulary (stable identifiers for catalog consumers). */
export const NAME_ANOMALY_FLAGS = Object.freeze([
  'missing-md-extension',
  'missing-year',
  'invalid-year',
  'missing-source-separator',
  'multiple-source-separators',
  'missing-source-suffix',
  'invalid-source-suffix',
  'implicit-headline-separator',
  'missing-headline-separator',
  'missing-column-tag',
  'missing-title',
  'overlong-name',
  'overlong-title',
  'embedded-whitespace',
  'control-char',
  'invisible-char',
  'combining-mark',
  'math-alphanumeric',
  'emoji-or-exotic-glyph',
  'domain-in-filename',
  'instruction-like-text',
]);

export const BODY_ANOMALY_FLAGS = Object.freeze([
  'crlf-line-endings',
  'utf8-bom',
  'embedded-html',
  'external-url',
  'remote-image',
  'obfuscated-domain',
  'promotional-gambling-copy',
  'timestamp-footer',
  'empty-body',
  'existing-frontmatter',
]);

/** Fields that mark a parsed document as anomalous or unsafe for cleanup. */
export const ANOMALY_TAG_SET = new Set([
  ...NAME_ANOMALY_FLAGS,
  ...BODY_ANOMALY_FLAGS,
  'exact-body-duplicate',
  'shared-body-template',
  'topic-source-collision',
]);
