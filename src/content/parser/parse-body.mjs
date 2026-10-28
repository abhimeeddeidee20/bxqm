/**
 * Document body parser and anomaly detector.
 *
 * Extracts deterministic body facts (timestamp footer, first line, links,
 * template signature) without mutating or rewriting the source document.
 */

import crypto from 'node:crypto';
import { BODY_ANOMALY_FLAGS } from './constants.mjs';

const BODY_ANOMALY_SET = new Set(BODY_ANOMALY_FLAGS);
const TIMESTAMP_RE = /^更新时间：(\d{4})年(\d{2})月(\d{2})日(\d{2})时(\d{2})分(\d{2})秒/u;
const FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n---\r?\n/u;

function addFlag(flags, flag) {
  if (BODY_ANOMALY_SET.has(flag)) flags.add(flag);
}

/** Detect body-level formatting and content anomalies. */
export function detectBodyAnomalies(text) {
  if (typeof text !== 'string') {
    throw new TypeError('detectBodyAnomalies expects a string');
  }
  const flags = new Set();
  if (text.length === 0 || text.trim().length === 0) addFlag(flags, 'empty-body');
  if (text.includes('\r\n')) addFlag(flags, 'crlf-line-endings');
  if (text.charCodeAt(0) === 0xfeff) addFlag(flags, 'utf8-bom');
  if (FRONTMATTER_RE.test(text)) addFlag(flags, 'existing-frontmatter');
  if (/<[a-z][^>]*>/iu.test(text)) addFlag(flags, 'embedded-html');
  if (/https?:\/\/[^\s)]+/iu.test(text)) addFlag(flags, 'external-url');
  if (/!\[[^\]]*\]\([^)]+\)/u.test(text)) addFlag(flags, 'remote-image');
  if (/[\u0332]{2,}|[\u{1d400}-\u{1d7ff}]{2,}/u.test(text)) addFlag(flags, 'obfuscated-domain');
  if (/(导师带赚|两期必中|包赚包赔|首存|返利|存款3送|网址复制浏览器打开)/u.test(text)) {
    addFlag(flags, 'promotional-gambling-copy');
  }
  if (/更新时间：/u.test(text)) addFlag(flags, 'timestamp-footer');
  return [...flags].sort((a, b) => a.localeCompare(b, 'en'));
}

/** Stable body signature with the variable first line and timestamp footer removed. */
export function templateSignature(text) {
  if (typeof text !== 'string') {
    throw new TypeError('templateSignature expects a string');
  }
  const normalized = text.replace(/\r\n/g, '\n').replace(/^\uFEFF/, '');
  const lines = normalized.split('\n');
  const stable = lines
    .slice(1)
    .filter((line) => !/^更新时间：/u.test(line))
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim();
  return crypto.createHash('sha256').update(stable).digest('hex');
}

/** Extract the in-body "更新时间：..." timestamp as an ISO-8601 string, if valid. */
export function extractUpdatedAt(text) {
  const match = TIMESTAMP_RE.exec(String(text ?? ''));
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  const date = new Date(Date.UTC(+year, +month - 1, +day, +hour, +minute, +second));
  const valid = date.getUTCFullYear() === +year
    && date.getUTCMonth() === +month - 1
    && date.getUTCDate() === +day
    && date.getUTCHours() === +hour
    && date.getUTCMinutes() === +minute
    && date.getUTCSeconds() === +second;
  return valid ? `${year}-${month}-${day}T${hour}:${minute}:${second}+08:00` : null;
}

/** Parse a document body into deterministic metadata and anomaly flags. */
export function parseBody(text) {
  if (typeof text !== 'string') {
    throw new TypeError('parseBody expects a string');
  }
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const firstLine = lines.find((line) => line.trim().length > 0) || '';
  const bodyAnomalies = detectBodyAnomalies(text);
  return {
    bytes: Buffer.byteLength(text, 'utf8'),
    lines: lines.length,
    bodySha256: crypto.createHash('sha256').update(text).digest('hex'),
    templateSha256: templateSignature(text),
    firstLine: firstLine.trim(),
    updatedAt: extractUpdatedAt(text),
    bodyAnomalies,
    hasAnomalies: bodyAnomalies.length > 0,
  };
}
