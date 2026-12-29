import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const scripts = html.split('<script').slice(1).map(part => {
  const start = part.indexOf('>');
  const end = part.indexOf('</script>');
  const tag = part.slice(0, start);
  const source = start >= 0 && end > start ? part.slice(start + 1, end).trim() : '';
  return { tag, source };
}).filter(x => x.source && !x.tag.includes('application/json') && !x.tag.includes('src='));

test('all inline JavaScript application scripts are syntactically valid', () => {
  assert.ok(scripts.length > 0, 'expected inline JavaScript scripts');
  for (const [index, script] of scripts.entries()) {
    assert.doesNotThrow(() => new Function(script.source), 'inline JavaScript #' + (index + 1));
  }
});
