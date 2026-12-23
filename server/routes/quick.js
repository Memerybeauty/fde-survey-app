import {createInsights,sheets} from '../services/insights.js';
import {dictionary} from '../services/insight-model.js';
import { Router } from 'express';
import { initialize } from '../services/integrated.js';
import { badRequest } from '../errors.js';
import { catalog, detailKeys } from '../services/templates.js';
import { analyze } from '../services/analysis.js';
import { workbook, csv } from '../services/workbook.js';
import { focus, verified, units, sources } from '../../public/js/model.js';

const text = (v) => typeof v === 'string' && !!v.trim();
const validId = (v) => text(v) && /^[\w-]{1,100}$/.test(v);
function check(ok) {
  if (!ok) throw badRequest('数据格式或范围不正确，请检查后重试');
}
function lists(obj, keys) {
  for (const key of keys) check(Array.isArray(obj[key]) && obj[key].every(text));
}
function checkRows(rows) {
  check(
    Array.isArray(rows) &&
      rows.every((r) => validId(r?.id) && text(r.name)) &&
      new Set(rows.map((r) => r.id)).size === rows.length
  );
}
function validateConfig(c) {
  check(c && [c.department, c.section, c.batch].every(text));
  for (const [v, max] of [
    [c.days, 366],
    [c.weeks, 53],
    [c.hours, 24]
  ])
    check(Number.isFinite(v) && v > 0 && v <= max);
  check(Number.isInteger(c.target) && c.target >= 0);
  lists(c, ['systems', 'pains', 'steps', 'inputs', 'actions', 'outputs']);
  for (const key of ['systems', 'pains', 'steps', 'inputs', 'actions', 'outputs']) check(c[key].length > 0);
}
function validateRows(s) {
  checkRows(s.duties);
  checkRows(s.activities);
  for (const d of s.duties) check(d.owner == null || typeof d.owner === 'string');
  for (const a of s.activities) {
    check(units.includes(a.unit) && sources.includes(a.source));
    check(
      a.card == null ||
        ['title', 'problem', 'input', 'output', 'acceptance'].every((k) => typeof a.card[k] === 'string')
    );
    check(s.duties.some((d) => d.id === a.duty));
    lists(a, ['pains', 'steps', 'inputs', 'actions', 'outputs', 'sensitiveTypes']);
    for (const v of [a.count, a.minutes, a.people, a.projects])
      check(v === '' || (Number.isFinite(v) && v >= 0 && v <= 1000000));
    check(typeof a.included === 'boolean' && typeof a.checked === 'boolean' && typeof a.focus === 'boolean');
    if (a.checked && a.source !== '待核定') check(a.people >= 1);
  }
}
export function quickRouter(service) {
  const db = service.db,
    r = Router(),
    base = {...catalog(service),...dictionary};
  db.exec(`CREATE TABLE IF NOT EXISTS quick_surveys(id TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS quick_settings(id INTEGER PRIMARY KEY, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS quick_reviews(survey TEXT REFERENCES quick_surveys(id) ON DELETE CASCADE, activity TEXT, payload TEXT NOT NULL, PRIMARY KEY(survey,activity));`);
  const originals = new Map(base.templates.flatMap(t => t.activities.map(a => [a.id, a])));
  function config() {
    const saved = JSON.parse(db.prepare('SELECT payload FROM quick_settings WHERE id=1').get()?.payload || 'null');
    if (!saved) return base;
    for (const t of saved.templates) for (const a of t.activities) {
      a.details ??= originals.get(a.id)?.details || {};
    }
    return {...base,...saved};
  }
  initialize(service, config);
  function reportRow(agg) {
    return { ...agg.form, requirements: agg.requirements.filter((r) => !r.focusCard), raw: agg };
  }
  function all(query) {
    const { q = '', status = '', batch = '', role = '', section = '', department = '', id = '' } = query;
    check([q, status, batch, role, section, department, id].every((v) => typeof v === 'string'));
    return Array.from(service.matchingSurveys({}), reportRow).filter(
      (s) =>
        (!id || s.id === id) &&
        (!status || s.status === status || (status === '草稿' && s.status === '待补充')) &&
        (!batch || s.batch === batch) &&
        (!role || s.role === role) &&
        (!section || s.section === section) &&
        (!department || s.department === department) &&
        [s.name, s.department, s.role, s.employeeNo, s.id, s.section, s.batch]
          .join(' ')
          .toLowerCase()
          .includes(q.trim().toLowerCase())
    );
  }
  r.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  r.get('/library', (req, res) => res.json(service.matcher.entries));
  r.put('/library/:sid', (req, res) => {
    const sid = Number(req.params.sid);
    const { t, pain, ind, roles } = req.body || {};
    check(service.matcher.bySid(sid) && text(t) && typeof pain === 'string' && typeof ind === 'string');
    lists({ roles }, ['roles']);
    const fields = { t: t.trim(), pain, ind, roles };
    for (const k of ['solution','input','output','effect']) {
      const value = req.body[k] ?? service.matcher.bySid(sid)[k] ?? '';
      check(typeof value === 'string' && value.length <= 4000);
      fields[k] = value.trim();
    }
    service.editCase(sid, fields);
    res.json(service.matcher.bySid(sid));
  });
  r.get('/settings', (req, res) => res.json(config()));
  r.put('/settings', (req, res) => {
    const c = req.body;
    validateConfig(c);
    for(const k of Object.keys(dictionary)) c[k]??=config()[k];
    const keys = [...Object.keys(dictionary),'officeTools','aiTools','models','departments','categories','usage','uses','blocks'];
    lists(c,keys);
    check(keys.every(k=>c[k].length && new Set(c[k]).size===c[k].length));
    check(Array.isArray(c.dataForms) && c.dataForms.length===base.dataForms.length &&
      c.dataForms.every((d,i)=>d?.value===base.dataForms[i].value && text(d.label)));
    check(c.roleDepartments && typeof c.roleDepartments==='object' && !Array.isArray(c.roleDepartments));
    for (const [id,depts] of Object.entries(c.roleDepartments))
      check(validId(id) && Array.isArray(depts) && depts.every(d=>c.departments.includes(d)));
    check(Array.isArray(c.templates) && c.templates.every(t => validId(t?.id) && text(t.label)));
    const ids = new Set(c.templates.map(t => t.id));
    check(ids.size === c.templates.length);
    const previous = config().templates;
    check(previous.every(t => ids.has(t.id)));
    check(Array.isArray(c.baseRoles) && c.baseRoles.length===base.baseRoles.length &&
      c.baseRoles.every((r,i)=>r?.id===base.baseRoles[i].id && text(r.label)));
    const labels = new Set();
    for(const r of c.baseRoles){
      r.label=r.label.trim();
      check(!labels.has(r.label) && !service.roles.some(v=>v.id!==r.id && [v.label,...(v.names||[])].includes(r.label)));
      labels.add(r.label);
    }
    for (const t of c.templates) {
      t.label = t.label.trim();
      if (labels.has(t.label) || service.roles.some(r => r.id !== t.id && [r.label, ...(r.names || [])].includes(t.label)))
        throw badRequest('岗位名称重复，请使用其他名称');
      labels.add(t.label);
      const b = previous.find(row => row.id === t.id) || { duties: [], activities: [] };
      check(!service.roles.some(r => r.id === t.id) || base.templates.some(r => r.id === t.id));
      check(typeof t.positioning === 'string');
      validateRows(t);
      for (const a of t.activities) {
        if (!a.details) continue;
        check(typeof a.details === 'object' && !Array.isArray(a.details));
        for (const [k, v] of Object.entries(a.details)) {
          check(detailKeys.includes(k));
          check(typeof v === (['hasSop','peak','standardProcess','sensitive'].includes(k) ? 'boolean' : 'string'));
        }
        if (a.details.dataForm) check(service.meta.dataForms.some(d => d.value === a.details.dataForm));
      }
      lists(t, ['qualifications', 'systems']);
      check(t.duties.length && t.activities.every(a => ['systems','materials','deliverable'].every(k => typeof a[k] === 'string')));
      check(new Set(t.activities.map(a => a.name.trim())).size === t.activities.length);
      check(b.duties.every((d) => t.duties.some((row) => row.id === d.id)));
      check(b.activities.every((a) => t.activities.some((row) => row.id === a.id)));
    }
    db.prepare('INSERT OR REPLACE INTO quick_settings VALUES(1,?)').run(JSON.stringify(c));
    res.json(c);
  });
  r.get('/records', (req, res) =>
    res.json(
      all(req.query).map(({ id, name, employeeNo, status, batch, department, section, role }) => ({
        id,
        name,
        employeeNo,
        status,
        batch,
        department,
        section,
        role
      }))
    )
  );
  r.get('/cases', (req, res) =>
    res.json(service.matcher.forRole(String(req.query.role || ''), String(req.query.q || ''), 3))
  );
  r.put('/reviews/:id/:aid', (req, res) => {
    const s = service.aggregate(req.params.id).form;
    check(s.status === '已提交' && focus(s).some((a) => a.id === req.params.aid && verified(a)));
    const { api, tech, cost, note } = req.body;
    check([api, tech, cost].every((n) => [null, 0, 0.5, 1].includes(n)) && typeof note === 'string');
    db.prepare('INSERT OR REPLACE INTO survey_reviews VALUES(?,?,?)').run(
      s.id,
      req.params.aid,
      JSON.stringify({ api, tech, cost, note })
    );
    res.json({ ok: true });
  });
  const engine=service.insights=createInsights(service);
  function buildReport(req) {
    const records = all({ status: '已提交', ...req.query });
    const reviews = Object.fromEntries(
      db
        .prepare('SELECT * FROM survey_reviews')
        .all()
        .map((v) => [v.survey + '/' + v.activity, JSON.parse(v.payload)])
    );
    return {records,...engine.build(records,analyze(records,reviews),reviews)};
  }
  r.get('/insight-job',(req,res)=>res.set('Cache-Control','no-store').json(engine.status()));
  r.get('/insights',(req,res)=>{
    const {tabs,info}=buildReport(req);
    res.set('Cache-Control','no-store');
    if(req.query.format==='xlsx'){
      check(['','1','2','3'].includes(req.query.panel||''));
      return res.attachment('AI-insights.xlsx').send(Buffer.from(workbook(sheets(info,req.query.panel))));
    }
    res.json({report:tabs,info});
  });
  r.post(['/score','/insights'],(req,res)=>{
    if(!req.is('application/json')||req.get('sec-fetch-site')==='cross-site')return res.sendStatus(403);
    const mode=req.body.mode||'score';
    check(['score','mine','strategy','review','pilot'].includes(mode));
    if(mode==='review'||mode==='pilot'){
      const {info}=buildReport(req);
      if(mode==='review')engine.review(info,req.body.changes||[req.body]);
      else engine.pilot(info,req.body);
      return res.json({ok:true});
    }
    const query={...req.query};
    const job=engine.run(()=>buildReport({query}),mode);
    res.json(req.path==='/score'?buildReport(req).tabs:job);
  });
  r.get('/report', (req, res) => {
    const {records,tabs}=buildReport(req);

    switch (req.query.format) {
      case 'xlsx':
        return res.attachment('FDE-analysis.xlsx').send(Buffer.from(workbook(tabs)));
      case 'csv':
        check(Object.hasOwn(tabs, req.query.tab));
        return res.attachment('FDE-data.csv').type('text/csv').send(csv(tabs[req.query.tab]));
      case 'json':
        return res.attachment('FDE-data.json').json({ records, tabs });
      default:
        return res.json(tabs);
    }
  });
  return r;
}
