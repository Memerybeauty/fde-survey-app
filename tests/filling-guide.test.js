import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { logicModalBody, STEPS } from '../public/js/views/partials.js';

test('填写说明保留六个阶段，首页展开开始前，填报时优先展开当前阶段', () => {
  const guide = readFileSync(new URL('../public/filling-guide.md', import.meta.url), 'utf8');
  for (const { key, num } of [{ num: '开始前' }, ...STEPS]) {
    const html = logicModalBody(guide, key);
    const sections = [...html.matchAll(/<details class="logic__sec" (open)?>\s*<summary>(.*?)<\/summary>/g)];
    assert.equal(sections.length, 7);
    assert.equal(sections.filter(match => match[1]).length, 1);
    assert.equal(sections[0][1], 'open');
    assert.ok(sections[0][2].startsWith(num));
    assert.doesNotMatch(html, /\*\*|不再填写|旧版选项/);
  }
});
