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
