#!/usr/bin/env node
'use strict';

/**
 * vector-motion-bench: Deterministic SVG/HTML Vector Animation Verification Harness
 *
 * Validates:
 *   1. DOM / XML syntax well-formedness & root viewport declaration
 *   2. Animation timeline keyframe continuity (SMIL keyTimes & CSS @keyframes)
 *   3. Geometric bounding-box overflow against declared viewBox
 *
 * Usage:
 *   node harness/verify_frames.js <artifact.svg|html> [--task benchmarks/sample_task.json]
 */

const fs = require('fs');
const path = require('path');

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr'
]);

function extractSvgFragment(source) {
  const match = source.match(/<svg\b[\s\S]*?<\/svg>/i);
  return match ? match[0] : null;
}

function parseViewBox(svgFragment) {
  const vbMatch = svgFragment.match(/\bviewBox\s*=\s*["']\s*([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)\s*["']/i);
  if (vbMatch) {
    return vbMatch.slice(1, 5).map(Number);
  }
  const wMatch = svgFragment.match(/\bwidth\s*=\s*["']\s*([\d.]+)/i);
  const hMatch = svgFragment.match(/\bheight\s*=\s*["']\s*([\d.]+)/i);
  if (wMatch && hMatch) {
    return [0, 0, Number(wMatch[1]), Number(hMatch[1])];
  }
  return null;
}

function checkDomSyntax(source) {
  const errors = [];
  const svgFragment = extractSvgFragment(source);
  if (!svgFragment) {
    errors.push('Missing root <svg>...</svg> element.');
    return { passed: false, errors, svgFragment: null };
  }

  // Strip comments, CDATA, and script/style contents before tag balance check
  const cleaned = svgFragment
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');

  const tagRegex = /<\/?([a-zA-Z][\w:-]*)(\s[^<>]*?)?(\/?)>/g;
  const stack = [];
  let m;

  while ((m = tagRegex.exec(cleaned)) !== null) {
    const full = m[0];
    const tagName = m[1].toLowerCase();
    const selfClosing = m[3] === '/' || VOID_TAGS.has(tagName);
    const isClosing = full.startsWith('</');

    if (isClosing) {
      if (stack.length === 0) {
        errors.push(`Unexpected closing tag </${tagName}>.`);
      } else {
        const expected = stack.pop();
        if (expected !== tagName) {
          errors.push(`Mismatched closing tag </${tagName}>; expected </${expected}>.`);
        }
      }
    } else if (!selfClosing) {
      stack.push(tagName);
    }
  }

  if (stack.length > 0) {
    errors.push(`Unclosed tag(s): ${stack.join(', ')}.`);
  }

  const viewBox = parseViewBox(svgFragment);
  if (!viewBox || viewBox.some((v) => !Number.isFinite(v)) || viewBox[2] <= 0 || viewBox[3] <= 0) {
    errors.push('Invalid or missing positive viewBox / width+height declaration on <svg>.');
  }

  return { passed: errors.length === 0, errors, svgFragment, viewBox };
}

function checkTimelineContinuity(source) {
  const errors = [];
  let keyframesChecked = 0;

  // 1. Check SMIL animation elements (<animate>, <animateTransform>, <animateMotion>)
  const smilRegex = /<(animate|animateTransform|animateMotion)\b([^>]*)>/gi;
  let m;
  while ((m = smilRegex.exec(source)) !== null) {
    keyframesChecked += 1;
    const attrs = m[2];

    const durMatch = attrs.match(/\bdur\s*=\s*["']\s*([\d.]+)\s*(ms|s)?\s*["']/i);
    if (!durMatch || Number(durMatch[1]) <= 0) {
      errors.push(`<${m[1]}> missing positive dur attribute.`);
    }

    const ktMatch = attrs.match(/\bkeyTimes\s*=\s*["']([^"']+)["']/i);
    if (ktMatch) {
      const times = ktMatch[1].split(';').map((t) => Number(t.trim()));
      if (times.some((t) => !Number.isFinite(t) || t < 0 || t > 1)) {
        errors.push(`<${m[1]}> contains out-of-range keyTimes: "${ktMatch[1]}".`);
      } else {
        if (times[0] !== 0 || times[times.length - 1] !== 1) {
          errors.push(`<${m[1]}> keyTimes must start at 0 and end at 1 (got ${times[0]}..${times[times.length - 1]}).`);
        }
        for (let i = 1; i < times.length; i += 1) {
          if (times[i] < times[i - 1]) {
            errors.push(`<${m[1]}> keyTimes not monotonically non-decreasing at index ${i}.`);
          }
        }
      }
    }
  }

  // 2. Check CSS @keyframes blocks
  const cssKeyframesRegex = /@keyframes\s+([\w-]+)\s*\{([\s\S]*?)\}\s*(?=@keyframes|<\/style>|$)/gi;
  while ((m = cssKeyframesRegex.exec(source)) !== null) {
    const name = m[1];
    const body = m[2];
    const stopRegex = /(from|to|\d+(?:\.\d+)?%)\s*\{/gi;
    const stops = [];
    let sm;
    while ((sm = stopRegex.exec(body)) !== null) {
      const raw = sm[1].toLowerCase();
      const pct = raw === 'from' ? 0 : raw === 'to' ? 100 : parseFloat(raw);
      stops.push(pct);
    }
    keyframesChecked += stops.length;
    if (stops.length < 2) {
      errors.push(`CSS @keyframes "${name}" defines fewer than 2 keyframe stops.`);
    }
    for (let i = 1; i < stops.length; i += 1) {
      if (stops[i] < stops[i - 1]) {
        errors.push(`CSS @keyframes "${name}" stops out of order (${stops[i - 1]}% -> ${stops[i]}%).`);
      }
    }
  }

  if (keyframesChecked === 0 && !/requestAnimationFrame\s*\(/.test(source)) {
    errors.push('No animation timeline detected (no SMIL elements, CSS @keyframes, or requestAnimationFrame loop).');
  }

  return { passed: errors.length === 0, keyframes_checked: keyframesChecked, errors };
}

function getNumericAttr(attrs, name, fallback = 0) {
  const re = new RegExp(`\\b${name}\\s*=\\s*["']\\s*([-\\d.]+)`, 'i');
  const m = attrs.match(re);
  return m ? Number(m[1]) : fallback;
}

function checkBoundingBox(svgFragment, viewBox) {
  const overflows = [];
  if (!svgFragment || !viewBox) {
    return { passed: false, viewBox: null, overflows: ['Cannot evaluate bounding boxes without valid <svg> and viewBox.'] };
  }

  const [vbX, vbY, vbW, vbH] = viewBox;
  const maxX = vbX + vbW;
  const maxY = vbY + vbH;

  function testBox(label, minX, minY, boxMaxX, boxMaxY) {
    if (minX < vbX || minY < vbY || boxMaxX > maxX || boxMaxY > maxY) {
      overflows.push({
        element: label,
        bounds: [minX, minY, boxMaxX, boxMaxY],
        viewBox: [vbX, vbY, maxX, maxY]
      });
    }
  }

  // Check <circle>
  const circleRegex = /<circle\b([^>]*)>/gi;
  let m;
  while ((m = circleRegex.exec(svgFragment)) !== null) {
    const cx = getNumericAttr(m[1], 'cx', 0);
    const cy = getNumericAttr(m[1], 'cy', 0);
    const r = getNumericAttr(m[1], 'r', 0);
    testBox(`circle(cx=${cx},cy=${cy},r=${r})`, cx - r, cy - r, cx + r, cy + r);
  }

  // Check <rect>
  const rectRegex = /<rect\b([^>]*)>/gi;
  while ((m = rectRegex.exec(svgFragment)) !== null) {
    const x = getNumericAttr(m[1], 'x', 0);
    const y = getNumericAttr(m[1], 'y', 0);
    const w = getNumericAttr(m[1], 'width', 0);
    const h = getNumericAttr(m[1], 'height', 0);
    testBox(`rect(x=${x},y=${y},w=${w},h=${h})`, x, y, x + w, y + h);
  }

  // Check <ellipse>
  const ellipseRegex = /<ellipse\b([^>]*)>/gi;
  while ((m = ellipseRegex.exec(svgFragment)) !== null) {
    const cx = getNumericAttr(m[1], 'cx', 0);
    const cy = getNumericAttr(m[1], 'cy', 0);
    const rx = getNumericAttr(m[1], 'rx', 0);
    const ry = getNumericAttr(m[1], 'ry', 0);
    testBox(`ellipse(cx=${cx},cy=${cy},rx=${rx},ry=${ry})`, cx - rx, cy - ry, cx + rx, cy + ry);
  }

  return { passed: overflows.length === 0, viewBox, overflows };
}

function verifyArtifact(filePath) {
  const source = fs.readFileSync(filePath, 'utf8');
  const domResult = checkDomSyntax(source);
  const timelineResult = checkTimelineContinuity(source);
  const bboxResult = checkBoundingBox(domResult.svgFragment, domResult.viewBox);

  const stageResults = [domResult.passed, timelineResult.passed, bboxResult.passed];
  const score = Number((stageResults.filter(Boolean).length / stageResults.length).toFixed(4));

  return {
    artifact: path.basename(filePath),
    passed: stageResults.every(Boolean),
    score,
    checks: {
      dom_syntax: { passed: domResult.passed, errors: domResult.errors },
      timeline_continuity: timelineResult,
      bounding_box: bboxResult
    }
  };
}

if (require.main === module) {
  const target = process.argv[2];
  if (!target) {
    console.error('Usage: node harness/verify_frames.js <path-to-artifact.svg|html>');
    process.exit(2);
  }
  if (!fs.existsSync(target)) {
    console.error(`Error: file not found: ${target}`);
    process.exit(2);
  }
  const report = verifyArtifact(target);
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.passed ? 0 : 1);
}

module.exports = { verifyArtifact, checkDomSyntax, checkTimelineContinuity, checkBoundingBox };
