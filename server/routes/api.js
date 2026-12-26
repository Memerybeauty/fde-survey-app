import {describeDemand} from '../services/describe-demand.js';
import { initialize } from '../services/integrated.js';
import {
  breakdown,
  confirmActivities,
  preview,
  previewActivities,
  previewWorkItems,
  saveWorkItems
} from '../services/breakdown.js';
import { analyze } from '../services/analysis.js';
import { workbook } from '../services/workbook.js';
import { quickRouter } from './quick.js';
import express from 'express';
import { HttpError } from '../errors.js';
import { buildAnalysisCsv, buildMarkdown, buildActivitiesCsv, buildRequirementsCsv, buildAiScenariosCsv, exportFilename } from '../services/export.js';

const wrap = fn => (req, res, next) => {
  try { fn(req, res, next); } catch (err) { next(err); }
};

export function createApiRouter(service, trial, draftModel, workflowModel) {
  const r = express.Router();
  r.use('/quick', quickRouter(service));

  r.get('/health', (req, res) => res.json({
    ok: true,
    service: 'fde-survey-api',
    version: service.version,
    time: new Date().toISOString()
  }));
  r.get('/ready', (req, res) => {
    service.db.prepare('SELECT 1 AS ok').get();
    res.json({ ready: true, service: 'fde-survey-api', version: service.version, time: new Date().toISOString() });
  });

  r.get('/meta', (req, res) => {
    const m = {...service.meta,...service.settings()};
    const configured = new Map(service.settings().templates.map(t=>[t.id,t]));
    res.json({
      roles: [...service.roles.map(r => ({...r, ...configured.get(r.id)})),
        ...[...configured.values()].filter(t => !service.roles.some(r => r.id === t.id))].map(role => ({
        id: role.id, label: m.baseRoles.find(r=>r.id===role.id)?.label||configured.get(role.id)?.label||role.label, tagline: role.tagline, names: role.names, keywords: role.keywords, systems:configured.get(role.id)?.systems||[],
        deptHint: role.deptHint || '', positioning: role.positioning,
        qualifications: role.qualifications, notice: role.notice,
        duties: role.duties, activityCount: role.activities.length
      })),
      officeTools:m.officeTools, aiTools:m.aiTools, models:m.models, departments:m.departments, roleDepartments:m.roleDepartments,
      categories: m.categories, freqLabels: m.freqLabels, volatilityOptions: m.volatilityOptions,
      dataForms: m.dataForms, sopTypes: m.sopTypes, forms: m.forms, thresholds: m.thresholds,
      deepseek:!!process.env.DEEPSEEK_API_KEY, unified:true, casesTotal: service.matcher.total, casesLibUrl: service.matcher.libUrl
    });
  });

  r.get('/surveys', wrap((req, res) => res.json(service.listSurveys({ q: req.query.q, status: req.query.status }))));
  r.get('/employees/:employeeNo', wrap((req, res) => {
    const employee = service.findEmployee(req.params.employeeNo);
    res.json(employee ? { found: true, ...employee } : { found: false });
  }));
  r.post('/surveys', wrap((req, res) => res.status(201).json(service.createSurvey(req.body || {}))));
  // Only individual survey routes can reach the trial store. All collection,
  // export, review and scoring endpoints continue to use the real service.
  initialize(trial, service.settings);
  const sessions = new Map();
  function expire(id) {
    sessions.delete(id);
    trial.db.prepare('DELETE FROM surveys WHERE id=?').run(id);
  }
  const sweep = setInterval(() => {
    for (const [id, touched] of sessions)
      if (Date.now() - touched >= 3600000) expire(id);
  }, 60000);
  sweep.unref();
  trial.stop = () => clearInterval(sweep);
  r.post('/surveys/sample', wrap((req, res) => {
    if (sessions.size >= 100) expire(sessions.keys().next().value);
    initialize(trial, service.settings);
    trial.matcher = service.matcher;
    const sample = trial.createSample();
    sessions.set(sample.id, Date.now());
    res.status(201).json(sample);
  }));
  r.param('id', (req, res, next, id) => {
    req.store = service;
    if (!id.startsWith('demo_')) return next();
    if (req.method === 'DELETE' && req.route.path === '/surveys/:id') {
      if (sessions.has(id)) expire(id);
      return res.json({ok:true});
    }
    if (!sessions.has(id)) return next(new HttpError(404,'DEMO_EXPIRED','体验已结束，请从首页重新载入示例'));
    if (['submit','duplicate','reopen','export'].includes(req.route.path.split('/').at(-1)))
      return next(new HttpError(403,'DEMO_ONLY','示例仅供体验，无法提交、复制或导出'));
    sessions.delete(id);
    sessions.set(id, Date.now());
    trial.matcher = service.matcher;
    req.store = trial;
    next();
  });

  r.get('/surveys/export', wrap((req, res) => {
    const { format = 'summary', q = '', status = 'all' } = req.query;
    if (!['xlsx','summary', 'activities', 'requirements', 'aiScenarios', 'json'].includes(format)
        || !['all', 'draft', 'submitted'].includes(status) || typeof q !== 'string') {
      throw new HttpError(400, 'BAD_REQUEST', '导出格式或筛选条件无效');
    }
    const surveys = service.matchingSurveys({ q, status: status === 'all' ? '' : status });
    if(format==='xlsx'){
      const rows=Array.from(surveys,agg=>({...agg.form,raw:agg,requirements:agg.requirements.filter(r=>!r.focusCard)}));
      const reviews=Object.fromEntries(service.db.prepare('SELECT * FROM survey_reviews').all().map(v=>[v.survey+'/'+v.activity,JSON.parse(v.payload)]));
      return res.set('Cache-Control','no-store').attachment('FDE-analysis.xlsx').send(Buffer.from(workbook(service.insights.build(rows,analyze(rows,reviews),reviews).tabs)));
    }
    const json = format === 'json';
    const data = json ? Array.from(surveys) : buildAnalysisCsv(surveys, format);
    if (!data?.length) throw new HttpError(404, 'NOT_FOUND', '没有符合条件的调研');
    const date = new Date().toISOString().slice(0, 10);
    res.set('Cache-Control', 'no-store').attachment(`fde-${format}-${status}-${date}.${json ? 'json' : 'csv'}`);
    if (json) res.json(data);
    else res.type('text/csv').send(data);
  }));

  r.post('/surveys/:id/breakdown', async (req,res,next) => {
    try {
      const {selected,previewId}=req.body || {};
      res.json(selected==null ? await preview(req.store,req.params.id,req.store.isTrial ? null : undefined) :
        breakdown(req.store,req.params.id,selected,previewId));
    } catch(err) { next(err); }
  });
  r.post('/surveys/:id/work-items/preview', async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store').json(
        await previewWorkItems(req.store, req.params.id, req.body?.text, workflowModel, req.body?.items)
      );
    } catch (err) { next(err); }
  });
  r.post('/surveys/:id/work-items', wrap((req, res) => res.json(
    saveWorkItems(req.store, req.params.id, req.body?.items)
  )));
  r.post('/surveys/:id/activities/preview', async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store').json(
        await previewActivities(req.store, req.params.id, workflowModel)
      );
    } catch (err) { next(err); }
  });
  r.post('/surveys/:id/activities/generate', wrap((req, res) => res.json(
    confirmActivities(req.store, req.params.id, req.body || {})
  )));
  r.get('/cases/:sid', wrap((req,res) => {
    const item = service.matcher.bySid(Number(req.params.sid));
    if (!item) throw new HttpError(404,'NOT_FOUND','未找到案例');
    res.json(item);
  }));
  r.get('/surveys/:id', wrap((req, res) => res.json(req.store.aggregate(req.params.id))));
  r.patch('/surveys/:id/draft',wrap((req,res)=>res.json(req.store.saveDraft(req.params.id,req.body||{}))));
  r.patch('/surveys/:id', wrap((req, res) => res.json(req.store.updateSurvey(req.params.id, req.body || {}))));
  r.delete('/surveys/:id', wrap((req, res) => res.json(req.store.deleteSurvey(req.params.id))));
  r.post('/surveys/:id/duplicate', wrap((req, res) => res.status(201).json(req.store.duplicateSurvey(req.params.id))));
  r.post('/surveys/:id/apply-preset', wrap((req, res) => {
    const { roleId, force } = req.body || {};
    res.json(req.store.applyPreset(req.params.id, roleId, { force: !!force }));
  }));

  r.post('/surveys/:id/activities', wrap((req, res) => res.status(201).json(req.store.addActivity(req.params.id, req.body || {}))));
  r.post('/surveys/:id/activities/bulk', wrap((req, res) => res.json(req.store.bulkInclude(req.params.id, !!req.body?.included,req.body?.quality===true))));
  r.patch('/surveys/:id/activities/:aid', wrap((req, res) => res.json(req.store.updateActivity(req.params.id, req.params.aid, req.body || {}))));
  r.delete('/surveys/:id/activities/:aid', wrap((req, res) => res.json(req.store.deleteActivity(req.params.id, req.params.aid))));

  r.post('/surveys/:id/describe-demand', async (req,res,next) => {
    if (!req.is('application/json') || req.get('sec-fetch-site')==='cross-site') return res.sendStatus(403);
    try {
      res.set('Cache-Control','no-store').json(await describeDemand(req.store,req.params.id,req.body || {},draftModel));
    } catch (err) { next(err); }
  });
  r.post('/surveys/:id/requirements', wrap((req, res) => res.status(201).json(req.store.addRequirement(req.params.id, req.body || {}))));
  r.patch('/surveys/:id/requirements/:rid', wrap((req, res) => res.json(req.store.updateRequirement(req.params.id, req.params.rid, req.body || {}))));
  r.delete('/surveys/:id/requirements/:rid', wrap((req, res) => res.json(req.store.deleteRequirement(req.params.id, req.params.rid))));

  r.get('/surveys/:id/cases', wrap((req, res) => res.json(req.store.casesFor(req.params.id, {
    activityId: req.query.activityId || null,
    top: req.query.top || 5
  }))));

  r.post('/surveys/:id/reopen', wrap((req, res) => res.json(req.store.reopen(req.params.id, req.body?.submittedAt))));
  r.post('/surveys/:id/submit', wrap((req, res) => res.json(req.store.submit(req.params.id))));

  r.get('/surveys/:id/export', wrap((req, res) => {
    const format = String(req.query.format || 'json');
    const agg = req.store.aggregate(req.params.id);
    const base = exportFilename(agg, format === 'json' ? 'json' : format === 'md' ? 'md' : 'csv');
    res.setHeader('Content-Disposition', `attachment; filename="fde-survey.${format === 'json' ? 'json' : format === 'md' ? 'md' : 'csv'}"; filename*=UTF-8''${encodeURIComponent(base)}`);
    if (format === 'json') {
      res.type('application/json; charset=utf-8').send(JSON.stringify(agg, null, 2));
    } else if (format === 'md') {
      res.type('text/markdown; charset=utf-8').send(buildMarkdown(agg));
    } else if (format === 'csv-activities') {
      res.type('text/csv; charset=utf-8').send(buildActivitiesCsv(agg));
    } else if (format === 'csv-requirements') {
      res.type('text/csv; charset=utf-8').send(buildRequirementsCsv(agg));
    } else if (format === 'csv-ai-scenarios') {
      res.type('text/csv; charset=utf-8').send(buildAiScenariosCsv(agg));
    } else {
      throw new HttpError(400, 'BAD_REQUEST', '不支持的导出格式，可选：json / md / csv-activities / csv-requirements / csv-ai-scenarios');
    }
  }));

  r.use((req, res, next) => next(new HttpError(404, 'NOT_FOUND', '接口不存在')));
  return r;
}
