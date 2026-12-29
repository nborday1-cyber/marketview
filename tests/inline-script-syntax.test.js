import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const scripts = html.split('<script').slice(1).map(part => {
  const start = part.indexOf('>');
  const end = part.indexOf('</script>');
  return start >= 0 && end > start ? part.slice(start + 1, end).trim() : '';
});

test('all inline application scripts are syntactically valid JavaScript', () => {
  assert.ok(scripts.length > 0, 'expected inline scripts');
  for (const [index, source] of scripts.entries()) {
    if (!source) continue;
    assert.doesNotThrow(() => new Function(source), 'inline script #' + (index + 1));
  }
});
