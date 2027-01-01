import test from 'node:test';
import assert from 'node:assert/strict';
import { createDraftQueue } from '../public/js/draft-queue.js';

function fixture(patch) {
  const survey = { id: 'draft', status: 'draft', form: { revision: 1 } };
  const saved = [], errors = [];
  const queue = createDraftQueue({
    current: () => survey, patch, onSaving() {},
    onSaved: result => saved.push(result), onError: error => errors.push(error)
  });
  return { survey, saved, errors, queue };
}

test('保存期间继续编辑，第二次写入使用新版本，只应用最终响应', async () => {
  const calls = [];
  const { queue, saved } = fixture(async (id, batch) => {
    calls.push(batch);
    return { id, form: { revision: batch.revision + 1 } };
  });
  queue.queueSurveySave({ step: 1 });
  const first = queue.flushSaves();
  queue.queueSurveySave({ form: { revision: 1, name: '第二次' } });
  queue.queueActivitySave('a', { included: true });
  assert.equal(first, queue.flushSaves());
  await first;
  assert.deepEqual(calls.map(c => c.revision), [1, 2]);
  assert.equal(calls[1].survey.form.revision, 2);
  assert.equal(calls[1].acts.a.included, true);
  assert.deepEqual(saved, [{ id: 'draft', form: { revision: 3 } }]);
  assert.equal(queue.hasPending(), false);
});

test('网络中断后重试，保留旧批次的未修改字段和最新输入', async () => {
  const calls = [];
  const { queue, errors } = fixture(async (id, batch) => {
    calls.push(batch);
    if (calls.length === 1) throw Error('offline');
    return { id, form: { revision: 2 } };
  });
  queue.queueReqSave('r', { input: '材料', output: '旧' });
  queue.queueSurveySave({ step: 4 });
  const first = queue.flushSaves();
  queue.queueReqSave('r', { output: '新' });
  await first;
  assert.equal(errors[0].message, 'offline');
  assert.equal(queue.hasPending(), true);
  await queue.flushSaves();
  assert.deepEqual(calls[1].reqs.r, { input: '材料', output: '新' });
  assert.equal(calls[1].survey.step, 4);
  assert.equal(calls[1].revision, 1);
  assert.equal(queue.hasPending(), false);
});

test('版本冲突保留待保存内容，退出示例后丢弃试填批次', async () => {
  const { queue, errors, survey } = fixture(async () => { throw Object.assign(Error('conflict'), { status: 409 }); });
  queue.queueSurveySave({ step: 2 });
  await queue.flushSaves();
  assert.equal(errors[0].status, 409);
  assert.equal(queue.hasPending(), true);
  assert.equal(survey.form.revision, 1);
  queue.discard();
  survey.status = 'submitted';
  queue.queueSurveySave({ step: 3 });
  assert.equal(queue.hasPending(), false);
});

test('异常响应不能确认保存或覆盖当前调研', async () => {
  const { queue, saved, errors } = fixture(async () => ({ id: 'other', form: { revision: 5 } }));
  queue.queueSurveySave({ step: 1 });
  await queue.flushSaves();
  assert.equal(saved.length, 0);
  assert.equal(errors.length, 1);
  assert.equal(queue.hasPending(), true);
  queue.discard();
});
