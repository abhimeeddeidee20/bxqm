#!/usr/bin/env node
/**
 * Categorized Markdown content migration.
 *
 * Moves root-level *.md documents into content/<category>/ directories while
 * preserving exact file bytes and original basenames. A traceable mapping
 * (Markdown + JSON) records every old root path -> new content path together
 * with a SHA-256 checksum for verification.
 *
 * Usage:
 *   node scripts/migrate-content/migrate.mjs [--root <dir>] [--content-dir <name>] [--dry-run] [--quiet]
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { detectNameAnomalies, parseFilename } from '../inventory-root-md/inventory.mjs';

export const DEFAULT_ROOT = path.resolve(process.cwd());
export const DEFAULT_CONTENT_DIR = 'content';
export const DEFAULT_MAPPING_DOC = 'content/FILE-MAPPING.md';
export const DEFAULT_MAPPING_JSON = 'content/migration-map.json';
export const MIGRATION_DATE = '2026-10-24';

/** Target categories in display order. */
export const CATEGORIES = [
  {
    id: 'official-notices',
    label: '官方通知',
    dir: 'official-notices',
    description: '抖音通报体、官方发布/函告/定稿/整改/条款/修订类文档',
  },
  {
    id: 'case-analysis',
    label: '案例剖析',
    dir: 'case-analysis',
    description: '案例剖析、复盘、揭秘、解读、研判、洞察类分析文档',
  },
  {
    id: 'rankings-guides',
    label: '榜单速览与使用指南',
    dir: 'rankings-guides',
    description: '榜单、速览、必看、秒懂科普、指南/手册/教程/技巧类文档',
  },
  {
    id: 'finance-columns',
    label: '财经专栏',
    dir: 'finance-columns',
    description: '财经专栏、资讯播报、市场/投资/金融类常规文档',
  },
  {
    id: 'special-cases',
    label: '特殊文件名归档',
    dir: 'special-cases',
    description: '含指令式文本、过长名称、特殊字形或域名等风险文件名的文档，原样保留',
  },
];

export const CATEGORY_BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));

/** Filename anomalies that force a document into special-cases. */
const SPECIAL_NAME_FLAGS = new Set([
  'instruction-like-text',
  'overlong-name',
  'emoji-or-exotic-glyph',
  'control-char',
  'invisible-char',
  'combining-mark',
  'math-alphanumeric',
  'domain-in-filename',
  'missing-year',
  'missing-source-separator',
  'multiple-headline-separators',
]);

/**
 * Ordered classification rules. First match wins; finance-columns is the
 * explicit fallback so every Markdown file receives a deterministic category.
 */
export const CLASSIFICATION_RULES = [
  {
    id: 'special-cases',
    test: (parsed, anomalies) => anomalies.some((flag) => SPECIAL_NAME_FLAGS.has(flag)),
  },
  {
    id: 'official-notices',
    test: (parsed) =>
      /^\d{4}\s*抖音/.test(parsed.basename) ||
      /官方|通知|公告|函告|整改|通报|定稿|条款|修订|核准|批复|政策研判/.test(parsed.headlinePrefix),
  },
  {
    id: 'case-analysis',
    test: (parsed) =>
      /案例|复盘|剖析|揭秘|探究|省思|解读|解析|析理|研判|洞察|观察|评估|真相|纠偏|纪实|调查|线索梳理|脉络|深度|纵览|前瞻|趋势|热点知识/.test(
        parsed.headlinePrefix + parsed.topic,
      ),
  },
  {
    id: 'rankings-guides',
    test: (parsed) =>
      /榜单|速览|必看|第一|今日|本月|每周|每日|热榜|严选|优选|优质|精选|秒懂|指南|手册|攻略|教程|方法|技巧|实用|实操|实战|玩家|玩法|百科|科普|常识|知识|问答|清单|名录|图鉴|盘点|汇总|总览|汇编|合集|全动态|全视角|全览|全资讯|大合集|大精选|推荐|聚焦|要闻|快讯|解读|测评/.test(
        parsed.headlinePrefix + parsed.topic,
      ),
  },
  { id: 'finance-columns', test: () => true },
];

/** Determine the destination category id for a Markdown filename. */
export function classifyDestination(filename) {
  const parsed = parseFilename(filename);
  const anomalies = detectNameAnomalies(filename);
  for (const rule of CLASSIFICATION_RULES) {
    if (rule.test(parsed, anomalies)) return rule.id;
  }
  throw new Error(`No classification rule matched: ${filename}`);
}

function sha256Of(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function escapeCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function assertDirectory(root) {
  const resolved = path.resolve(root);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Root directory does not exist: ${resolved}`);
  }
  return resolved;
}

/** Validate relative directory name to avoid path traversal outside root. */
function safeRelativeDir(name, fallback) {
  const value = name || fallback;
  if (path.isAbsolute(value) || value.split(/[\\/]+/).some((part) => part === '..')) {
    throw new Error(`Invalid content directory: ${value}`);
  }
  return value;
}

/**
 * Build a migration plan without modifying any file.
 * Throws if a destination already exists with different content or if paths collide.
 */
export function planMigration(root = DEFAULT_ROOT, contentDirName = DEFAULT_CONTENT_DIR) {
  const resolvedRoot = assertDirectory(root);
  const relContentDir = safeRelativeDir(contentDirName, DEFAULT_CONTENT_DIR);
  const contentRoot = path.join(resolvedRoot, relContentDir);

  const filenames = fs.readdirSync(resolvedRoot)
    .filter((name) => name.endsWith('.md') && fs.statSync(path.join(resolvedRoot, name)).isFile())
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));

  const seenDestinations = new Set();
  const plans = filenames.map((filename) => {
    const category = classifyDestination(filename);
    const categoryInfo = CATEGORY_BY_ID.get(category);
    const source = path.join(resolvedRoot, filename);
    const destination = path.join(contentRoot, categoryInfo.dir, filename);
    const relativeDestination = path.posix.join(
      relContentDir.split(path.sep).join('/'),
      categoryInfo.dir,
      filename,
    );
    if (seenDestinations.has(relativeDestination)) {
      throw new Error(`Destination collision: ${relativeDestination}`);
    }
    seenDestinations.add(relativeDestination);

    const text = fs.readFileSync(source, 'utf8');
    const checksum = sha256Of(text);
    let status = 'pending';
    if (fs.existsSync(destination)) {
      if (!fs.statSync(destination).isFile()) {
        throw new Error(`Destination is not a regular file: ${destination}`);
      }
      const existingChecksum = sha256Of(fs.readFileSync(destination, 'utf8'));
      if (existingChecksum !== checksum) {
        throw new Error(`Refusing to overwrite conflicting destination: ${relativeDestination}`);
      }
      status = 'already-migrated';
    }
    return {
      filename,
      category,
      categoryLabel: categoryInfo.label,
      source,
      destination,
      relativeDestination,
      bytes: Buffer.byteLength(text, 'utf8'),
      sha256: checksum,
      status,
      nameAnomalies: detectNameAnomalies(filename),
    };
  });

  return { root: resolvedRoot, contentRoot, relContentDir, plans };
}

/** Summarize a plan or applied migration by category. */
export function summarizeByCategory(plans) {
  const counts = new Map(CATEGORIES.map((c) => [c.id, 0]));
  for (const p of plans) counts.set(p.category, (counts.get(p.category) || 0) + 1);
  return CATEGORIES.map((c) => ({ id: c.id, label: c.label, count: counts.get(c.id) || 0 }));
}

/** Build the machine-readable mapping object. */
export function buildMapping(plan, previousMapping = null) {
  const existingByFilename = new Map(
    Array.isArray(previousMapping?.entries) ? previousMapping.entries.map((e) => [e.filename, e]) : [],
  );
  const entries = plan.plans.map((p) => ({
    filename: p.filename,
    originalPath: p.filename,
    destinationPath: p.relativeDestination,
    category: p.category,
    categoryLabel: p.categoryLabel,
    bytes: p.bytes,
    sha256: p.sha256,
    status: p.status,
  }));
  for (const [filename, entry] of existingByFilename) {
    if (!plan.plans.some((p) => p.filename === filename)) entries.push(entry);
  }
  entries.sort((a, b) => a.filename.localeCompare(b.filename, 'zh-CN'));
  return {
    version: 1,
    date: MIGRATION_DATE,
    root: plan.root,
    contentDir: plan.relContentDir.split(path.sep).join('/'),
    total: entries.length,
    categories: summarizeByCategory(entries.map((e) => ({ category: e.category }))),
    entries,
  };
}

/** Render the human-readable traceability table. */
export function renderMappingMarkdown(mapping) {
  const out = [];
  out.push('# 根目录文档迁移映射表');
  out.push('');
  out.push(`> 迁移日期：${mapping.date}。由 \`node scripts/migrate-content/migrate.mjs\` 生成；`);
  out.push('> 原始根目录路径与新路径一一对应，SHA-256 用于校验迁移前后正文未被改动。');
  out.push('> 机器可读版本见 [migration-map.json](migration-map.json)。');
  out.push('');
  out.push('## 分类汇总');
  out.push('');
  out.push('| 分类目录 | 类别 | 文档数 |');
  out.push('| --- | --- | ---: |');
  for (const c of mapping.categories) {
    out.push(`| \`${mapping.contentDir}/${c.id}/\` | ${escapeCell(c.label)} | ${c.count} |`);
  }
  out.push(`| **合计** | — | **${mapping.total}** |`);
  out.push('');
  out.push('## 逐文件映射');
  out.push('');
  out.push('| # | 原根目录路径 | 迁移后路径 | 分类 | SHA-256（前 12 位） |');
  out.push('| ---: | --- | --- | --- | --- |');
  mapping.entries.forEach((e, i) => {
    out.push(
      `| ${i + 1} | \`${escapeCell(e.originalPath)}\` | \`${escapeCell(e.destinationPath)}\` | ${escapeCell(e.category)} | \`${e.sha256.slice(0, 12)}\` |`,
    );
  });
  out.push('');
  return out.join('\n');
}

/**
 * Execute the migration.
 * Returns { plan, mapping, moved, deduplicated } without writing mapping files in dry-run mode.
 */
export function applyMigration(options = {}) {
  const {
    root = DEFAULT_ROOT,
    contentDir = DEFAULT_CONTENT_DIR,
    mappingDoc = DEFAULT_MAPPING_DOC,
    mappingJson = DEFAULT_MAPPING_JSON,
    dryRun = false,
    quiet = false,
  } = options;

  const plan = planMigration(root, contentDir);
  const pending = plan.plans.filter((p) => p.status === 'pending');
  const deduplicated = plan.plans.filter((p) => p.status === 'already-migrated');

  if (!dryRun) {
    for (const category of CATEGORIES) {
      fs.mkdirSync(path.join(plan.contentRoot, category.dir), { recursive: true });
    }
    for (const p of pending) {
      fs.mkdirSync(path.dirname(p.destination), { recursive: true });
      try {
        fs.renameSync(p.source, p.destination);
      } catch (err) {
        if (err.code !== 'EXDEV') throw err;
        fs.copyFileSync(p.source, p.destination);
        fs.unlinkSync(p.source);
      }
      if (sha256Of(fs.readFileSync(p.destination, 'utf8')) !== p.sha256) {
        throw new Error(`Checksum mismatch after move: ${p.relativeDestination}`);
      }
    }
    for (const p of deduplicated) {
      fs.unlinkSync(p.source);
    }

    const resolvedRoot = plan.root;
    const jsonPath = path.resolve(resolvedRoot, mappingJson);
    const docPath = path.resolve(resolvedRoot, mappingDoc);
    let previousMapping = null;
    if (fs.existsSync(jsonPath)) {
      try {
        previousMapping = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      } catch {
        throw new Error(`Existing mapping JSON is invalid: ${jsonPath}`);
      }
    }
    const mapping = buildMapping(plan, previousMapping);
    fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
    fs.mkdirSync(path.dirname(docPath), { recursive: true });
    fs.writeFileSync(jsonPath, `${JSON.stringify(mapping, null, 2)}\n`, 'utf8');
    fs.writeFileSync(docPath, renderMappingMarkdown(mapping), 'utf8');
    if (!quiet) {
      console.log(`Moved ${pending.length} root Markdown files into ${mapping.contentDir}/ (${deduplicated.length} deduplicated)`);
      console.log(`Mapping written -> ${docPath}, ${jsonPath}`);
    }
    return { plan, mapping, moved: pending.length, deduplicated: deduplicated.length };
  }

  const mapping = buildMapping(plan);
  if (!quiet) {
    console.log(`[dry-run] ${pending.length} files to move, ${deduplicated.length} already migrated`);
    for (const c of summarizeByCategory(plan.plans)) {
      console.log(`  ${mapping.contentDir}/${c.id}/: ${c.count}`);
    }
  }
  return { plan, mapping, moved: 0, deduplicated: deduplicated.length };
}

/** CLI entry point returning an exit code. */
export function main(argv = process.argv.slice(2)) {
  let root = DEFAULT_ROOT;
  let contentDir = DEFAULT_CONTENT_DIR;
  let mappingDoc = DEFAULT_MAPPING_DOC;
  let mappingJson = DEFAULT_MAPPING_JSON;
  let dryRun = false;
  let quiet = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (['--root', '--content-dir', '--mapping-doc', '--mapping-json'].includes(arg) && argv[i + 1] === undefined) {
      throw new Error(`Missing value for ${arg}`);
    } else if (arg === '--root') root = argv[++i];
    else if (arg === '--content-dir') contentDir = argv[++i];
    else if (arg === '--mapping-doc') mappingDoc = argv[++i];
    else if (arg === '--mapping-json') mappingJson = argv[++i];
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--quiet') quiet = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  applyMigration({ root, contentDir, mappingDoc, mappingJson, dryRun, quiet });
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    process.exitCode = main();
  } catch (err) {
    console.error(`[migrate] ${err.message}`);
    process.exitCode = 1;
  }
}
