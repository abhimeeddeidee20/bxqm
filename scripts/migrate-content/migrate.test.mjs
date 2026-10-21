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

test('CATEGORIES define the five documented target directories', () => {
  assert.deepEqual(
    CATEGORIES.map((c) => c.dir),
    ['official-notices', 'case-analysis', 'rankings-guides', 'finance-columns', 'special-cases'],
  );
  assert.equal(CATEGORY_BY_ID.size, CATEGORIES.length);
  for (const c of CATEGORIES) {
    assert.ok(c.label.length > 0);
    assert.ok(c.description.length > 0);
  }
});

test('classifyDestination routes representative filenames deterministically', () => {
  const expected = {
    '2026 抖音专项简报福彩网开奖直播--泰宁财经.md': 'official-notices',
    '2026官方函告：聚彩彩98456vip--峨眉山财经.md': 'official-notices',
    '2026案例剖析｜彩神中国有限公司--东方财经.md': 'case-analysis',
    '2026财经析理：988彩票平台怎么样--南美财经.md': 'case-analysis',
    '2026必看榜单：365速发国际 - APP下载--埃及财经.md': 'rankings-guides',
    '2026秒懂课堂：万彩网app登录入口--入门财经.md': 'rankings-guides',
    '2026超全指南：添彩网是哪里的公司--优酷投资.md': 'rankings-guides',
    '2026财经专栏：800彩票下载--海峡财经.md': 'finance-columns',
    '2026本月要闻：彩8VIII--下面全部严格以「财经」二字结尾，纯TXT格式、一行一词、无重复、不含后缀网站等额外字，直接复制保存即可👇.md': 'special-cases',
  };
  for (const [filename, category] of Object.entries(expected)) {
    assert.equal(classifyDestination(filename), category, filename);
  }
});

test('classifyDestination uses headline prefix rather than topic for official notices', () => {
  // "官方" appears in the topic, not the headline prefix -> not an official notice.
  assert.equal(
    classifyDestination('2026科普优选榜添彩网平台登录方式--星远财经.md'),
    'rankings-guides',
  );
  assert.equal(
    classifyDestination('2027科普规范：30娱乐官网app下载教程--报表人财经.md'),
    'rankings-guides',
  );
});

test('special name anomalies take precedence over every other rule', () => {
  assert.equal(
    classifyDestination('2026官方引擎：988彩票最新705版本多人在线地址.新世界游戏.cc--互联观察.md'),
    'special-cases',
  );
  assert.equal(
    classifyDestination('2026热榜观察：乐发Ⅱ2--户外纵横.md'),
    'special-cases',
  );
});

test('planMigration produces a collision-free plan with checksums and does not move files', () => {
  const fixture = makeFixture();
  try {
    const plan = planMigration(fixture.root, 'content');
    assert.equal(plan.plans.length, SAMPLE_FILES.length);
    assert.ok(plan.plans.every((p) => p.status === 'pending'));
    assert.ok(plan.plans.every((p) => /^[a-f0-9]{64}$/.test(p.sha256)));
    assert.equal(new Set(plan.plans.map((p) => p.relativeDestination)).size, SAMPLE_FILES.length);
    assert.ok(plan.plans.every((p) => p.relativeDestination.startsWith('content/')));
    assert.equal(fs.readdirSync(fixture.root).filter((n) => n.endsWith('.md')).length, SAMPLE_FILES.length);
    assert.ok(!fs.existsSync(plan.contentRoot));
  } finally {
    fixture.cleanup();
  }
});

test('applyMigration moves all files without altering bytes and writes mapping artifacts', () => {
  const fixture = makeFixture();
  try {
    const result = applyMigration({
      root: fixture.root,
      mappingDoc: DEFAULT_MAPPING_DOC,
      mappingJson: DEFAULT_MAPPING_JSON,
      quiet: true,
    });
    assert.equal(result.moved, SAMPLE_FILES.length);
    assert.equal(result.deduplicated, 0);
    assert.equal(result.mapping.total, SAMPLE_FILES.length);
    assert.equal(result.mapping.date, MIGRATION_DATE);
    assert.equal(fs.readdirSync(fixture.root).filter((n) => n.endsWith('.md')).length, 0);

    const json = JSON.parse(fs.readFileSync(path.join(fixture.root, DEFAULT_MAPPING_JSON), 'utf8'));
    assert.deepEqual(json, result.mapping);
    const doc = fs.readFileSync(path.join(fixture.root, DEFAULT_MAPPING_DOC), 'utf8');
    assert.match(doc, /# 根目录文档迁移映射表/);
    assert.match(doc, /content\/official-notices\//);
    assert.match(doc, /content\/special-cases\//);

    for (const entry of json.entries) {
      const dest = path.join(fixture.root, ...entry.destinationPath.split('/'));
      assert.ok(fs.existsSync(dest), dest);
      const text = fs.readFileSync(dest, 'utf8');
      assert.equal(
        crypto.createHash('sha256').update(text).digest('hex'),
        entry.sha256,
      );
      assert.equal(entry.originalPath, entry.filename);
    }
  } finally {
    fixture.cleanup();
  }
});

test('applyMigration is idempotent on repeated runs', () => {
  const fixture = makeFixture();
  try {
    applyMigration({ root: fixture.root, quiet: true });
    const second = applyMigration({ root: fixture.root, quiet: true });
    assert.equal(second.moved, 0);
    assert.equal(second.deduplicated, SAMPLE_FILES.length);
    const json = JSON.parse(fs.readFileSync(path.join(fixture.root, DEFAULT_MAPPING_JSON), 'utf8'));
    assert.equal(json.total, SAMPLE_FILES.length);
    assert.equal(json.entries.length, SAMPLE_FILES.length);
  } finally {
    fixture.cleanup();
  }
});

test('planMigration rejects invalid roots and unsafe content directories', () => {
  assert.throws(() => planMigration(path.join(os.tmpdir(), 'bxqm-no-such-root-xyz')), /does not exist/);
  const fixture = makeFixture(['2026财经专栏：800彩票下载--海峡财经.md']);
  try {
    assert.throws(() => planMigration(fixture.root, '../escape'), /Invalid content directory/);
    assert.throws(() => planMigration(fixture.root, path.resolve('abs')), /Invalid content directory/);
  } finally {
    fixture.cleanup();
  }
});

test('planMigration refuses to overwrite a conflicting destination', () => {
  const fixture = makeFixture(['2026财经专栏：800彩票下载--海峡财经.md']);
  try {
    const name = '2026财经专栏：800彩票下载--海峡财经.md';
    const dest = path.join(fixture.root, 'content', 'finance-columns', name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, 'different-content', 'utf8');
    assert.throws(() => planMigration(fixture.root), /Refusing to overwrite/);
  } finally {
    fixture.cleanup();
  }
});

test('buildMapping preserves entries from a previous mapping and summarizeByCategory counts correctly', () => {
  const previous = {
    entries: [
      {
        filename: 'legacy.md',
        originalPath: 'legacy.md',
        destinationPath: 'content/finance-columns/legacy.md',
        category: 'finance-columns',
        categoryLabel: '财经专栏',
        bytes: 1,
        sha256: 'a'.repeat(64),
        status: 'already-migrated',
      },
    ],
  };
  const plan = planMigration(makeFixture(['2026财经专栏：800彩票下载--海峡财经.md']).root);
  const mapping = buildMapping(plan, previous);
  assert.equal(mapping.total, 2);
  assert.ok(mapping.entries.some((e) => e.filename === 'legacy.md'));
  const doc = renderMappingMarkdown(mapping);
  assert.match(doc, /legacy\.md/);
  const summary = summarizeByCategory(mapping.entries);
  assert.equal(summary.reduce((sum, c) => sum + c.count, 0), 2);
});

test('main validates CLI arguments and dry-run mode leaves files untouched', () => {
  const fixture = makeFixture(['2026财经专栏：800彩票下载--海峡财经.md']);
  try {
    assert.equal(main(['--root', fixture.root, '--dry-run', '--quiet']), 0);
    assert.equal(fs.readdirSync(fixture.root).filter((n) => n.endsWith('.md')).length, 1);
    assert.throws(() => main(['--root']), /Missing value/);
    assert.throws(() => main(['--unknown-flag']), /Unknown option/);
  } finally {
    fixture.cleanup();
  }
});
