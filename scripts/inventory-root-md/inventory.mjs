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
