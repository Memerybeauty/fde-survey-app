import {createInsights,sheets} from '../services/insights.js';
import { Router } from 'express';
import { initialize } from '../services/integrated.js';
import { badRequest } from '../errors.js';
import { normalizeSettings, validateSettings } from '../services/settings.js';
import { analyze } from '../services/analysis.js';
import { workbook, csv } from '../services/workbook.js';

const text = (v) => typeof v === 'string' && !!v.trim();
function check(ok) {
  if (!ok) throw badRequest('数据格式或范围不正确，请检查后重试');
}
function lists(obj, keys) {
  for (const key of keys) check(Array.isArray(obj[key]) && obj[key].every(text));
}
export function quickRouter(service) {
  const db = service.db,
    r = Router();
  db.exec('CREATE TABLE IF NOT EXISTS quick_settings(id INTEGER PRIMARY KEY, payload TEXT NOT NULL);');
  function config() {
    const saved = JSON.parse(db.prepare('SELECT payload FROM quick_settings WHERE id=1').get()?.payload || 'null');
    return normalizeSettings(saved, service);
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
    const next = validateSettings(req.body || {}, service);
    db.prepare('INSERT OR REPLACE INTO quick_settings VALUES(1,?)').run(JSON.stringify(next));
    res.json(next);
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
  const engine=service.insights=createInsights(service);
  function buildReport(req) {
    const records = all({ status: '已提交', ...req.query });
    return {records,...engine.build(records,analyze(records))};
  }
  r.post('/demands',async(req,res)=>{
    check(req.is('application/json') && req.body && !engine.status().running);
    const {info}=buildReport(req);
    if(req.body.preview===true) return res.json(await engine.preview(info,req.body.refs));
    res.json(engine.save(info,req.body));
  });
  r.get('/insight-job',(req,res)=>res.set('Cache-Control','no-store').json(engine.status()));
  r.get('/insights',(req,res)=>{
    const {tabs,info}=buildReport(req);
    res.set('Cache-Control','no-store');
    if(req.query.format==='xlsx'){
      check(['','1','2'].includes(req.query.panel||''));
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
