import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { workbook } from '../server/services/workbook.js';

test('工作簿支持超过 Z 列并在筛选、表头和单元格中生成合法坐标', () => {
  const columns = Array.from({ length: 35 }, (_, i) => `列${i + 1}`);
  const values = Array.from({ length: 35 }, (_, i) => i + 1);
  const files = unzipSync(workbook({ 宽表: [columns, values] }));
  const xml = strFromU8(files['xl/worksheets/sheet1.xml']);
  assert.match(xml, /<c r="A1"/);
  assert.match(xml, /<c r="Z1"/);
  assert.match(xml, /<c r="AA1"/);
  assert.match(xml, /<c r="AI1"/);
  assert.match(xml, /<c r="AI2"><v>35<\/v><\/c>/);
  assert.match(xml, /<autoFilter ref="A1:AI2"\/>/);
  assert.doesNotMatch(xml, /<c r="[^A-Z]/);
});
