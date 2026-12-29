import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script\\b[^>]*>([\\s\\S]*?)<\\/script>/gi)];

test('all inline application scripts are syntactically valid JavaScript', () => {
  assert.ok(scripts.length > 0, 'expected inline scripts');
  for (const [index, match] of scripts.entries()) {
    const source = match[1].trim();
    if (!source) continue;
    assert.doesNotThrow(() => new Function(source), 'inline script #' + (index + 1));
  }
});
