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
export function detectBodyAnomalies(text) {
  const flags = [];
  if (text.includes('\r\n')) flags.push('crlf-line-endings');
  if (text.charCodeAt(0) === 0xfeff) flags.push('utf8-bom');
  if (/<[a-z][^>]*>/i.test(text)) flags.push('embedded-html');
  if (/https?:\/\/[^\s)]+/i.test(text)) flags.push('external-url');
  if (/!\[[^\]]*\]\([^)]+\)/.test(text)) flags.push('remote-image');
  if (/[\u0332]{2,}|[\u{1d400}-\u{1d7ff}]{2,}/u.test(text)) flags.push('obfuscated-domain');
  if (/(导师带赚|两期必中|包赚包赔|首存|返利|存款3送|网址复制浏览器打开)/.test(text)) {
    flags.push('promotional-gambling-copy');
  }
  if (/更新时间：/.test(text)) flags.push('timestamp-footer');
  return [...new Set(flags)];
}

/** Body signature with the variable first line and timestamp footer removed. */
export function templateSignature(text) {
  const normalized = text.replace(/\r\n/g, '\n').replace(/^\uFEFF/, '');
  const lines = normalized.split('\n');
  const stable = lines
    .slice(1)
    .filter((line) => !/^更新时间：/.test(line))
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim();
  return crypto.createHash('sha256').update(stable).digest('hex');
}

/** Scan a directory for root-level Markdown files. */
export function scanRoot(root = DEFAULT_ROOT) {
  const resolved = path.resolve(root);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Root directory does not exist: ${resolved}`);
  }
  return fs.readdirSync(resolved)
    .filter((name) => name.endsWith('.md') && fs.statSync(path.join(resolved, name)).isFile())
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

/** Build the full inventory dataset from a root directory. */
export function buildInventory(root = DEFAULT_ROOT) {
  const filenames = scanRoot(root);
  const entries = filenames.map((filename) => {
    const fullPath = path.join(path.resolve(root), filename);
    const text = fs.readFileSync(fullPath, 'utf8');
    const parsed = parseFilename(filename);
    const nameAnomalies = detectNameAnomalies(filename);
    const bodyAnomalies = detectBodyAnomalies(text);
    return {
      ...parsed,
      bytes: Buffer.byteLength(text, 'utf8'),
      lines: text.split(/\r?\n/).length,
      bodySha256: crypto.createHash('sha256').update(text).digest('hex'),
      templateSha256: templateSignature(text),
      nameAnomalies,
      bodyAnomalies,
      anomalies: [...new Set([...nameAnomalies, ...bodyAnomalies])],
      normalizedTopic: normalizeTopic(parsed.topic),
    };
  });

  // Cross-entry duplicate-risk aggregation.
  const byExactBody = new Map();
  const byTemplate = new Map();
  const byTopic = new Map();
  const bySource = new Map();
  for (const e of entries) {
    byExactBody.set(e.bodySha256, (byExactBody.get(e.bodySha256) || 0) + 1);
    byTemplate.set(e.templateSha256, (byTemplate.get(e.templateSha256) || 0) + 1);
    const topicKey = `${e.normalizedTopic}::${e.sourceSuffix}`;
    byTopic.set(topicKey, (byTopic.get(topicKey) || 0) + 1);
    bySource.set(e.sourceSuffix, (bySource.get(e.sourceSuffix) || 0) + 1);
  }
  for (const e of entries) {
    const risks = [];
    if (byExactBody.get(e.bodySha256) > 1) risks.push('exact-body-duplicate');
    if (byTemplate.get(e.templateSha256) > 1) risks.push('shared-body-template');
    if (byTopic.get(`${e.normalizedTopic}::${e.sourceSuffix}`) > 1) risks.push('topic-source-collision');
    e.duplicateRisks = risks;
    e.sourceSuffixFrequency = bySource.get(e.sourceSuffix) || 0;
    e.duplicateRiskLevel = risks.includes('exact-body-duplicate')
      ? 'high'
      : risks.includes('shared-body-template') || risks.includes('topic-source-collision')
        ? 'medium'
        : 'low';
  }
  return { root: path.resolve(root), entries, summary: summarize(entries) };
}

/** Aggregate counts for the report header. */
export function summarize(entries) {
  const countBy = (key) => {
    const m = new Map();
    for (const e of entries) m.set(e[key], (m.get(e[key]) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), 'zh-CN'));
  };
  const anomalyCounts = new Map();
  const riskCounts = new Map();
  for (const e of entries) {
    for (const a of e.anomalies) anomalyCounts.set(a, (anomalyCounts.get(a) || 0) + 1);
    riskCounts.set(e.duplicateRiskLevel, (riskCounts.get(e.duplicateRiskLevel) || 0) + 1);
  }
  return {
    total: entries.length,
    categories: countBy('category'),
    sourceSuffixes: countBy('sourceSuffix'),
    anomalies: [...anomalyCounts].sort((a, b) => b[1] - a[1]),
    duplicateRiskLevels: [...riskCounts].sort((a, b) => b[1] - a[1]),
    uniqueBodies: new Set(entries.map((e) => e.bodySha256)).size,
    uniqueTemplates: new Set(entries.map((e) => e.templateSha256)).size,
  };
}

function escapeCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/** Render the stable Markdown inventory report. */
export function renderMarkdown(inventory) {
  const { entries, summary, root } = inventory;
  const out = [];
  out.push('# 根目录 Markdown 基线清单');
  out.push('');
  out.push(`> 由 \`node scripts/inventory-root-md/inventory.mjs\` 自动生成，扫描目录：\`${root}\`。`);
  out.push('> 本文仅记录现状与风险，不修改任何源文档；字段定义见 [分类与命名基线](content-taxonomy.md)。');
  out.push('');
  out.push('## 汇总');
  out.push('');
  out.push(`- 文档总数：${summary.total}`);
  out.push(`- 唯一正文哈希：${summary.uniqueBodies}；唯一模板签名：${summary.uniqueTemplates}`);
  out.push(`- 重复风险分布：${summary.duplicateRiskLevels.map(([k, v]) => `${k}=${v}`).join('，') || '无'}`);
  out.push('');
  out.push('### 分类分布');
  out.push('');
  out.push('| 分类 | 数量 |');
  out.push('| --- | ---: |');
  for (const [k, v] of summary.categories) out.push(`| ${escapeCell(k)} | ${v} |`);
  out.push('');
  out.push('### 异常标记分布');
  out.push('');
  out.push('| 标记 | 数量 |');
  out.push('| --- | ---: |');
  for (const [k, v] of summary.anomalies) out.push(`| \`${escapeCell(k)}\` | ${v} |`);
  out.push('');
  out.push('### 来源后缀 Top 20');
  out.push('');
  out.push('| 来源后缀 | 数量 |');
  out.push('| --- | ---: |');
  for (const [k, v] of summary.sourceSuffixes.slice(0, 20)) out.push(`| ${escapeCell(k)} | ${v} |`);
  out.push('');
  out.push('## 逐文件清单');
  out.push('');
  out.push('| # | 文件名 | 分类 | 主题 | 来源后缀 | 异常字符/结构标记 | 重复风险 |');
  out.push('| ---: | --- | --- | --- | --- | --- | --- |');
  entries.forEach((e, i) => {
    const flags = [...e.anomalies, ...e.duplicateRisks].map((f) => `\`${f}\``).join(' ');
    out.push(`| ${i + 1} | ${escapeCell(e.filename)} | ${escapeCell(e.category)} | ${escapeCell(e.topic)} | ${escapeCell(e.sourceSuffix)} | ${flags || '—'} | ${e.duplicateRiskLevel} |`);
  });
  out.push('');
  return out.join('\n');
}

/** CLI entry point returning an exit code. */
export function main(argv = process.argv.slice(2)) {
  let root = DEFAULT_ROOT;
  let out = DEFAULT_OUT;
  let json = '';
  let quiet = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === '--root' || arg === '--out' || arg === '--json') && !argv[i + 1]) {
      throw new Error(`Missing value for ${arg}`);
    } else if (arg === '--root') root = argv[++i];
    else if (arg === '--out') out = argv[++i];
    else if (arg === '--json') json = argv[++i];
    else if (arg === '--quiet') quiet = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  const inventory = buildInventory(root);
  const outPath = path.resolve(out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, renderMarkdown(inventory), 'utf8');
  if (json) {
    const jsonPath = path.resolve(json);
    fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
    fs.writeFileSync(jsonPath, JSON.stringify(inventory, null, 2), 'utf8');
  }
  if (!quiet) {
    console.log(`Scanned ${inventory.summary.total} root Markdown files -> ${outPath}`);
    console.log(`Unique bodies: ${inventory.summary.uniqueBodies}, unique templates: ${inventory.summary.uniqueTemplates}`);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    process.exitCode = main();
  } catch (err) {
    console.error(`[inventory] ${err.message}`);
    process.exitCode = 1;
  }
}
