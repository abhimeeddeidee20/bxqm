#!/usr/bin/env node
/**
 * Root Markdown baseline inventory.
 *
 * Scans *.md files in the repository root, classifies each filename, detects
 * anomalous characters and duplicate risks, and emits a traceable Markdown
 * report (plus optional JSON) without modifying any source document.
 *
 * Usage:
 *   node scripts/inventory-root-md/inventory.mjs [--root <dir>] [--out <file>] [--json <file>] [--quiet]
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const DEFAULT_ROOT = path.resolve(process.cwd());
export const DEFAULT_OUT = 'docs/content-inventory.md';
export const MAX_FILENAME_LENGTH = 80;

const SOURCE_SEPARATOR = '--';
const HEADLINE_SEPARATORS = ['：', '｜'];

/** Prefix families used to group the noisy root-level headlines. */
export const CATEGORY_RULES = [
  { category: '抖音通报体', match: /^20\d\d\s*抖音/ },
  { category: '秒懂科普体', match: /^20\d\d\s*秒懂/ },
  { category: '官方汇编体', match: /^20\d\d\s*(?:官方|科普|专业)/ },
  { category: '案例解读体', match: /^20\d\d\s*(?:案例剖析|百科大全|爆点|变化解读|财经洞察|财经析理|财经专栏|场景遥瞻|境况|前景|发展研判|内核|内里|估值|事态复盘|内情)/ },
  { category: '榜单导览体', match: /^20\d\d\s*(?:第一|必看|今日|本月|热榜|严选|优选|优质|名家|全面|前沿|全景|精选)/ },
  { category: '泛资讯体', match: /^20\d\d/ },
  { category: '未分类', match: /^/ },
];

export function classifyCategory(basename) {
  for (const rule of CATEGORY_RULES) {
    if (rule.match.test(basename)) return rule.category;
  }
  return '未分类';
}

/** Extract the leading 4-digit year, if any. */
export function extractYear(basename) {
  const m = /^(\d{4})/.exec(basename);
  return m ? m[1] : '';
}

/**
 * Parse a root Markdown filename into structured fields.
 * Expected shape: <year><prefix><separator><topic>--<sourceSuffix>.md
 * Deviating shapes are retained and flagged rather than dropped.
 */
export function parseFilename(filename) {
  if (typeof filename !== 'string' || !filename.endsWith('.md')) {
    throw new TypeError('parseFilename expects a .md filename');
  }
  const basename = filename.slice(0, -3);
  const sepIndex = basename.lastIndexOf(SOURCE_SEPARATOR);
  const hasSource = sepIndex > 0;
  const titlePart = hasSource ? basename.slice(0, sepIndex) : basename;
  const sourceSuffix = hasSource ? basename.slice(sepIndex + SOURCE_SEPARATOR.length) : '';

  let separator = '';
  let headlinePrefix = '';
  let topic = titlePart;
  for (const candidate of HEADLINE_SEPARATORS) {
    const idx = titlePart.indexOf(candidate);
    if (idx > 0) {
      separator = candidate;
      headlinePrefix = titlePart.slice(0, idx);
      topic = titlePart.slice(idx + candidate.length);
      break;
    }
  }
  if (!separator) {
    headlinePrefix = extractYear(titlePart);
    topic = titlePart.slice(headlinePrefix.length).replace(/^\s+/, '');
  }

  return {
    filename,
    basename,
    year: extractYear(basename),
    headlinePrefix: headlinePrefix.trim(),
    separator,
    topic: topic.trim(),
    sourceSuffix: sourceSuffix.trim(),
    category: classifyCategory(basename),
  };
}

/** Normalize a topic into a collision key for near-duplicate detection. */
export function normalizeTopic(topic) {
  return String(topic ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u200b-\u200f\ufeff]+/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/(app|apk|官网|官方网站|下载|安装|入口|最新版|官方|正版|手机版|安卓|苹果|ios|v\d+(\.\d+)*)/g, '');
}

/** Detect suspicious characters, shapes and embedded instructions in a filename. */
export function detectNameAnomalies(filename) {
  const flags = [];
  const basename = filename.slice(0, -3);
  if (basename.length > MAX_FILENAME_LENGTH) flags.push('overlong-name');
  if (/\s/.test(basename)) flags.push('embedded-whitespace');
  if (/[\u200b-\u200f\ufeff\u00ad]/.test(basename)) flags.push('invisible-char');
  if (/[\u0300-\u036f]/.test(basename)) flags.push('combining-mark');
  if (/[\u{1d400}-\u{1d7ff}]/u.test(basename)) flags.push('math-alphanumeric');
  if (/[👇✅📢💰💵⚖️🎯]/.test(basename)) flags.push('emoji-or-exotic-glyph');
  if (/[^\u0000-\u007f\u00a0-\u024f\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef：｜「」【】·]/u.test(basename)) {
    flags.push('emoji-or-exotic-glyph');
  }
  if (/[\x00-\x1f\x7f]/.test(basename)) flags.push('control-char');
  if (!basename.includes(SOURCE_SEPARATOR)) flags.push('missing-source-separator');
  if (!/^\d{4}/.test(basename)) flags.push('missing-year');
  if (basename.includes('：') && basename.includes('｜')) flags.push('multiple-headline-separators');
  if (!basename.includes('：') && !basename.includes('｜')) flags.push('implicit-headline-separator');
  if (/\.(cc|vip|com|net|top|xyz)\b/i.test(basename)) flags.push('domain-in-filename');
  if (/(下面全部|直接复制保存|无重复|一行一词|严格以)/.test(basename)) flags.push('instruction-like-text');
  return [...new Set(flags)];
}

/** Detect formatting and content anomalies in a document body. */
