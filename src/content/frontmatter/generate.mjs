/**
 * Standard YAML frontmatter generation for parsed content records.
 *
 * Values are serialized as valid YAML scalars (quoted when needed) and the
 * output is deterministic so regenerating catalog/frontmatter is idempotent.
 */

import { ANOMALY_TAG_SET } from '../parser/constants.mjs';

const FRONTMATTER_DELIMITER = '---';

/** Quote a scalar for YAML when it contains delimiters, control chars or looks special. */
export function yamlScalar(value) {
  const str = String(value ?? '');
  if (str === '') return '""';
  if (/^(true|false|null|~|yes|no|on|off)$/iu.test(str)) return JSON.stringify(str);
  if (/^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/u.test(str)) return JSON.stringify(str);
  if (/^[&*!|>'"%@`{}\[\],#?:\-]|[ \n\r\t]|\s$|[\x00-\x1f\x7f]/u.test(str)) {
    return JSON.stringify(str);
  }
  return str;
}

/** Serialize an array of strings as a YAML flow sequence. */
export function yamlList(values) {
  const items = Array.isArray(values) ? values : [];
  return `[${items.map((v) => yamlScalar(v)).join(', ')}]`;
}

/** Build the frontmatter field object for a parsed record or raw filename. */
export function buildFrontmatterData(input) {
  const record = input && typeof input === 'object' && 'filename' in input && 'title' in input
    ? input
    : null;
  if (!record) {
    throw new TypeError('buildFrontmatterData expects a parsed record');
  }

  const anomalies = Array.isArray(record.anomalies)
    ? record.anomalies
    : [...new Set([...(record.nameAnomalies || []), ...(record.bodyAnomalies || [])])].sort((a, b) => a.localeCompare(b, 'en'));
  const tags = anomalies.filter((tag) => ANOMALY_TAG_SET.has(tag));
  const sources = record.sourceSuffix ? [record.sourceSuffix] : [];
  const themes = record.columnTag ? [record.columnTag] : [];

  return {
    id: record.id || '',
    title: record.title || '',
    year: record.year || '',
    columnTag: record.columnTag || '',
    sourceSuffix: record.sourceSuffix || '',
    separator: record.separator || '',
    headlineInferred: Boolean(record.headlineInferred),
    category: record.category || '',
    theme: themes,
    source: sources,
    tags,
    anomalies,
    hasAnomalies: anomalies.length > 0,
    updatedAt: record.updatedAt || null,
    bodySha256: record.bodySha256 || '',
    templateSha256: record.templateSha256 || '',
    normalizedTopic: record.normalizedTopic || '',
    filename: record.filename || '',
  };
}

/** Render standard YAML frontmatter block (including closing delimiters). */
export function renderFrontmatter(data) {
  const lines = [FRONTMATTER_DELIMITER];
  for (const [key, value] of Object.entries(data)) {
    if (value === null || value === undefined) lines.push(`${key}: null`);
    else if (typeof value === 'boolean') lines.push(`${key}: ${value ? 'true' : 'false'}`);
    else if (Array.isArray(value)) lines.push(`${key}: ${yamlList(value)}`);
    else lines.push(`${key}: ${yamlScalar(value)}`);
  }
  lines.push(FRONTMATTER_DELIMITER);
  return `${lines.join('\n')}\n`;
}

/** Generate frontmatter for a parsed record. */
export function generateFrontmatter(record) {
  return renderFrontmatter(buildFrontmatterData(record));
}

/** Strip an existing frontmatter block from a document body, if present. */
export function stripFrontmatter(text) {
  return String(text ?? '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/u, '');
}
