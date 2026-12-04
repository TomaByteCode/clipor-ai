import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findHighlights } from '../src/lib/highlights.ts';

test('requires timestamped speech', () => {
  assert.deepEqual(findHighlights([], 60, 15, 30), []);
});
test('suggestions respect duration and do not overlap', () => {
  const chunks = Array.from({length: 12}, (_, i) => ({start: i * 10, end: i * 10 + 8, text: 'How does this important idea work?'}));
  const clips = findHighlights(chunks, 120, 15, 30);
  assert.ok(clips.length > 1);
  for (const c of clips) {
    assert.ok(c.start >= 0 && c.end <= 120 && c.end-c.start >= 15 && c.end-c.start <= 30);
    assert.ok(clips.filter(other => other.start < c.end && other.end > c.start).length === 1);
  }
});
test('short videos fit within their actual duration', () => {
  assert.deepEqual(findHighlights([{start: 2, end: 4, text: 'Hello'}], 5, 15, 60), [{start:0,end:5}]);
});
