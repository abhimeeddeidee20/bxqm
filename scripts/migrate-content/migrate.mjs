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
