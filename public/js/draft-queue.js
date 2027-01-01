// Serialize writes per open survey. A failed batch stays underneath newer edits.
const empty = () => ({ survey: null, acts: {}, reqs: {} });

export function createDraftQueue({ current, patch, onSaved, onError, onSaving }) {
  let pending = empty();
  let timer;
  let active;
  let owner = 0;
  const hasPending = () => !!pending.survey || Object.keys(pending.acts).length > 0 || Object.keys(pending.reqs).length > 0;

  function enqueue(group, id, values) {
    const survey = current();
    if (!survey || survey.status === 'submitted') return;
    const target = group === 'survey' ? pending : pending[group];
    target[id] = { ...target[id], ...values };
    onSaving();
    clearTimeout(timer);
    timer = setTimeout(flushSaves, 650);
  }

  async function drain(options, generation) {
    while (generation === owner && hasPending()) {
      const survey = current();
      if (!survey) return;
      const batch = pending;
      pending = empty();
      onSaving();
      let response;
      try {
        response = await patch(survey.id, { ...batch, revision: survey.form.revision }, options);
        if (response?.id !== survey.id || !Number.isInteger(response?.form?.revision)) {
          throw Error('服务返回的调研版本无效');
        }
      } catch (error) {
        if (generation !== owner || current()?.id !== survey.id) return;
        pending.survey = batch.survey ? { ...batch.survey, ...pending.survey } : pending.survey;
        for (const group of ['acts', 'reqs']) {
          for (const [id, values] of Object.entries(batch[group])) {
            pending[group][id] = { ...values, ...pending[group][id] };
          }
        }
        clearTimeout(timer);
        onError(error);
        return;
      }
      if (generation !== owner || current()?.id !== survey.id) return;
      current().form.revision = response.form.revision;
      if (pending.survey?.form) pending.survey.form.revision = response.form.revision;
      if (!hasPending()) onSaved(response);
    }
  }

  function flushSaves(options = {}) {
    clearTimeout(timer);
    if (!active && hasPending()) {
      active = drain(options, owner).finally(() => { active = null; });
    }
    return active || Promise.resolve();
  }

  return {
    queueSurveySave: values => enqueue('survey', 'survey', values),
    queueActivitySave: (id, values) => enqueue('acts', id, values),
    queueReqSave: (id, values) => enqueue('reqs', id, values),
    flushSaves, hasPending,
    get active() { return active; },
    discard() {
      owner++;
      clearTimeout(timer);
      pending = empty();
    }
  };
}
