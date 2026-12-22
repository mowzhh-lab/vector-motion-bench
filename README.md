# vector-motion-bench

An automated, headless evaluation and frame-level geometric regression harness for benchmarking frontier models on multi-step, code-driven vector animation synthesis (SVG / HTML5 Canvas / procedural WebGL).

## Motivation

Evaluating long-horizon software engineering capabilities requires deterministic, non-subjective feedback loops. When generating coupled procedural graphics—combining mathematical physics solvers, hierarchical SVG DOM trees, and multi-track animation timelines—frontier models frequently lose cross-file state consistency and introduce structural or geometric regressions after 4–6 autonomous debugging iterations.

`vector-motion-bench` provides a reproducible verification pipeline that executes and inspects generated vector animation artifacts without human intervention, outputting structured JSON pass/fail telemetry.

## Architecture

```text
vector-motion-bench/
├── harness/
│   └── verify_frames.js       # Deterministic XML/DOM, timeline continuity & bbox validator
├── benchmarks/
│   └── sample_task.json       # Multi-step procedural physics & orbital trajectory tasks
└── README.md
```

## Verification Checks

`harness/verify_frames.js` runs three deterministic validation stages against a candidate SVG/HTML animation artifact:

1. **DOM / XML Well-Formedness**: Parses the document structure, verifies balanced tags, validates root `<svg>` viewport/viewBox declarations, and checks for malformed attributes.
2. **Timeline Keyframe Continuity**: Inspects declarative SMIL (`<animate>`, `<animateTransform>`, `<animateMotion>`) and CSS `@keyframes` / JS timeline declarations for monotonic keyTimes (`0..1`), positive durations, and continuous interpolation bounds.
3. **Bounding-Box Overflow Detection**: Evaluates static and keyframed geometric primitives (`<circle>`, `<rect>`, `<ellipse>`, `<path>`, `<polygon>`) against the declared `viewBox` to detect clipping or out-of-bounds divergence.

## Quick Start

```bash
node harness/verify_frames.js <path-to-artifact.svg|html> [--task benchmarks/sample_task.json]
```

### Example Output

```json
{
  "artifact": "candidate_orbit.svg",
  "passed": true,
  "score": 1.0,
  "checks": {
    "dom_syntax": { "passed": true, "errors": [] },
    "timeline_continuity": { "passed": true, "keyframes_checked": 6, "errors": [] },
    "bounding_box": { "passed": true, "viewBox": [0, 0, 800, 600], "overflows": [] }
  }
}
```

## Contact

- Lab: [Mowzhh Graphics & Systems Lab](https://mowzhh.top)
- Email: `research@mowzhh.top`
