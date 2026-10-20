import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import {
  CATEGORIES,
  CATEGORY_BY_ID,
  DEFAULT_MAPPING_DOC,
  DEFAULT_MAPPING_JSON,
  MIGRATION_DATE,
  applyMigration,
  buildMapping,
  classifyDestination,
  main,
  planMigration,
  renderMappingMarkdown,
  summarizeByCategory,
} from './migrate.mjs';

const SAMPLE_FILES = [
  '2026 抖音专项简报福彩网开奖直播--泰宁财经.md',
  '2026官方函告：聚彩彩98456vip--峨眉山财经.md',
  '2026案例剖析｜彩神中国有限公司--东方财经.md',
  '2026财经析理：988彩票平台怎么样--南美财经.md',
  '2026必看榜单：365速发国际 - APP下载--埃及财经.md',
  '2026秒懂课堂：万彩网app登录入口--入门财经.md',
  '2026超全指南：添彩网是哪里的公司--优酷投资.md',
  '2026财经专栏：800彩票下载--海峡财经.md',
  '2026本月要闻：彩8VIII--下面全部严格以「财经」二字结尾，纯TXT格式、一行一词、无重复、不含后缀网站等额外字，直接复制保存即可👇.md',
];

function makeFixture(files = SAMPLE_FILES) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bxqm-migrate-'));
  files.forEach((name, idx) => {
    fs.writeFileSync(path.join(root, name), `body-${idx}\r\nline-two-${name}\r\n`, 'utf8');
  });
  return {
    root,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}
