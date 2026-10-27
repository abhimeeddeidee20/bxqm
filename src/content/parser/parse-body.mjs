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
