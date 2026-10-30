/**
 * Unified content parser entry point.
 *
 * Combines filename and body parsing into a single metadata record with
 * cross-field anomaly flags and stable identifiers.
 */

import { ANOMALY_TAG_SET } from './constants.mjs';
import { cleanField, detectNameAnomalies, normalizeTopic, parseFilename } from './parse-filename.mjs';
import { detectBodyAnomalies, extractUpdatedAt, parseBody, templateSignature } from './parse-body.mjs';
