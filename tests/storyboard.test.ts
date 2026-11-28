import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFallbackStoryboard, buildStoryboardMessages, countWords, scriptLengthWarning, scriptLengthDistance, targetWordCount, targetSceneCount, parseStoryboard } from '../src/lib/storyboard.ts';

const request = { prompt: 'Ocean currents', style: '2D' as const, duration: 15, captions: true };

test('narration length warning and revision distance', () => {
  assert.equal(countWords('  one two\nthree '), 3);
  assert.ok(scriptLengthWarning('Too short.', 30));
  const good = Array(targetWordCount(30)).fill('word').join(' ');
  assert.equal(scriptLengthWarning(good, 30), null);
  assert.equal(scriptLengthDistance(good, 30), 0);
  assert.ok(scriptLengthWarning(good + ' ' + good, 30));
});

test('fallback preserves narration and does not invent assets', () => {
  const script = 'One two three four five six seven eight nine ten.';
  for (const duration of [15, 30, 45, 60]) {
    const scenes = buildFallbackStoryboard(script, { ...request, duration });
    assert.equal(scenes.length, targetSceneCount(duration));
    assert.equal(scenes.reduce((sum, scene) => sum + scene.duration, 0), duration);
    assert.equal(scenes.map(s => s.description.replace('Plan 2D visuals for: ', '')).join(' '), script);
    assert.ok(scenes.every(s => s.objects.length === 0 && s.animation === '' && countWords(s.caption) <= 8));
  }
  assert.deepEqual(buildFallbackStoryboard(' ', request), []);
  assert.equal(buildFallbackStoryboard('Hello', { ...request, captions: false })[0].caption, '');
});

test('small JSON format parses, invalid output is rejected', () => {
  assert.ok(buildStoryboardMessages(request, 'Test narration')[1].content.includes('Return exactly 2 objects'));
  assert.equal(parseStoryboard('No valid storyboard'), null);
  const scenes = parseStoryboard('[{"description":"Globe","objects":["globe"],"animation":"rotate","caption":"Earth"}]');
  assert.equal(scenes?.[0].description, 'Globe');
});
