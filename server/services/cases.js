/**
 * Local grounded case matcher (no network, no LLM).
 * Ported from the survey site v1 implementation:
 *   theme concept expansion + Chinese bigram BM25 (title x2, pain x1) + role prior x1.45 (+ IT x1.15).
 */
import { officialCases } from './official-cases.js';
const CONCEPTS = {
  '运维保障': ['运维', '服务器', '主机', '机房', '集群', '中间件', '数据库', '网络设备', '堡垒机', '可用率', 'sla', '系统运行', '线上环境'],
  '监控告警': ['告警', '监控', '报警', '阈值', '大盘', '指标异常', '巡检', '状态检查'],
  '巡检': ['巡检', '巡查', '点检', '巡检表', '巡检记录', '巡检日报', '机房巡检', '现场检查'],
  '日志': ['日志', 'log', '堆栈', '报错', '抓包', '错误码', '排查错误'],
  '值班交接': ['值班', '交接班', '交接', '排班', '轮班', '值守', '值班表', '夜班', '值班记录'],
  '故障根因': ['故障', '根因', 'rca', '复盘', '处置', '排障', '事故', '异常', '定位', '影响面', '归因', '损失'],
  '工单': ['工单', '报修', '派单', '派工', '分拨', '分派', '催办', '工单量', '提单', '处置单'],
  '变更发布': ['变更', '割接', '发布', '上线', '升级', '回滚', '迁移', '版本发布', '窗口期', '上线窗口'],
  '账号权限': ['账号', '帐号', '权限', '开通', '回收', '授权', '堡垒机', '离职', '调岗', '最小权限', '账号台账'],
  '备份容灾': ['备份', '恢复', '还原', '容灾', '演练', '备份成功率'],
  '资产台账': ['资产', '台账', '清单', 'cmdb', '盘点', '登记', '配置项', '归口', '台账更新'],
  '报告报表': ['月报', '周报', '日报', '季报', '年报', '报告', '报表', '总结', '汇报', '分析报告', '运行分析', '月度', '季度'],
  '文档知识': ['文档', '手册', 'sop', '规范', '制度', '知识库', '知识', '归档', '纪要', '培训材料', '操作手册', '指引'],
  '证书到期': ['证书', '资质', '到期', '有效期', '年检', '续期', '备案', '临期', '预警', '年审'],
  '审核核对': ['审核', '审批', '复核', '核对', '校验', '比对', '对账', '一致性', '自查', '审查', '稽核', '销项', '核查'],
  '数据汇总': ['汇总', '统计', '录入', '导出', '数据', '填表', '表格', 'excel', '取数', '收集', '整理', '填报'],
  '安全合规': ['安全', '合规', '漏洞', '补丁', '基线核查', '等保', '整改', '审计', '风险', '隐私', '权限审计', '漏扫'],
  '采购合同': ['采购', '供应商', '招标', '询价', '报价', '合同', '商务', '对账'],
  '会议纪要': ['会议', '纪要', '访谈', '讨论', '评审', '沟通'],
  '咨询问答': ['咨询', '问询', '答疑', '问答', '检索', '查询', '答复', '回复', '查找', '知识问答'],
  '培训考试': ['培训', '入职', '考试', '考核', '认证', '课件', '授课'],
  '计划提醒': ['排期', '计划', '进度', '提醒', '日程', '待办', '到期', '催办'],
  '成本费用': ['成本', '费用', '电费', '能耗', '账单', '预算', '报销', '核算'],
  '客户服务': ['客户', '投诉', '满意度', '回访', '服务', '响应'],
  '库存物料': ['库存', '库存量', '出入库', '库龄', '物料', '备件', '领用']
};

const ROLE_MAP = [
  [['运维', 'sre', '值班', '系统管理', '系统工程师'], ['技术支持', '生产', '研发']],
  [['网络', '硬件', '机房'], ['技术支持', '生产']],
  [['开发', '前端', '后端', '程序', '软件', '测试'], ['研发', '产品']],
  [['ai', '算法', '模型', '智能体', 'agent'], ['研发', '产品']],
  [['顾问', '咨询', '售前'], ['销售', '产品', '管理层']],
  [['运营', '电商', '新媒体', '内容'], ['运营', '市场']],
  [['市场', '品牌', '医学', '推广', '医生'], ['市场', '运营']],
  [['销售', '商务', '代表'], ['销售']],
  [['财务', '会计', '出纳', '资金'], ['财务']],
  [['人力', 'hr', '人事'], ['HR', '行政']],
  [['采购', '供应链', '物流'], ['采购', 'PMC']],
  [['法务', '合规'], ['法务']],
  [['行政', '后勤', '前台'], ['行政']],
  [['客服'], ['客服']],
  [['生产', '车间', '质量', 'qa', 'qc'], ['生产']]
];

function roleRoles(role) {
  const r = String(role || '').toLowerCase();
  for (const [kws, roles] of ROLE_MAP) {
    if (kws.some(k => r.includes(k))) return roles;
  }
  return [];
}

function tokens(s) {
  s = String(s || '').toLowerCase();
  const out = {};
  for (const k of Object.keys(CONCEPTS)) {
    if (CONCEPTS[k].some(kw => s.includes(kw))) out['#' + k] = 1;
  }
  const re = /[a-z][a-z0-9+#._-]*/g;
  let m;
  while ((m = re.exec(s))) if (m[0].length >= 2) out[m[0]] = (out[m[0]] || 0) + 1;
  const re2 = /[\u4e00-\u9fff]+/g;
  while ((m = re2.exec(s))) {
    const run = m[0];
    if (run.length === 1) out[run] = (out[run] || 0) + 1;
    for (let i = 0; i < run.length - 1; i++) {
      const bg = run.substr(i, 2);
      out[bg] = (out[bg] || 0) + 1;
    }
  }
  return out;
}

function addTok(dst, src, mult) {
  for (const k of Object.keys(src)) dst[k] = (dst[k] || 0) + src[k] * (mult || 1);
}

export function createCaseMatcher(rawData, edits = new Map()) {
  const RAW = rawData || { cases: [] };
  const LIB_URL = RAW.source || 'https://www.workbuddy.link/p/ZljbYQzFpALFLcPwKPlct1?source=2';
  const pre = RAW.prefixes || [];
  const CASES = (RAW.cases || []).map(r => ({
    sid: r[0],
    t: r[1],
    pain: r[2] || '',
    ind: (RAW.inds || [])[r[3]] || '',
    roles: (r[4] || []).map(i => (RAW.roles || [])[i]).filter(Boolean),
    score: r[5] || 0,
    src: (pre[r[6]] || '') + r[7] + '.html',
    ...officialCases[r[0]],
    ...edits.get(r[0])
  }));

  const DOCS = [];
  const DLEN = [];
  const DF = {};
  let AVGL = 1;

  CASES.forEach(c => {
    const d = {};
    addTok(d, tokens(c.t), 2);
    addTok(d, tokens(c.pain), 1);
    for (const key of ['solution','input','output','effect']) if (c[key]) addTok(d, tokens(c[key]), 1);
    let len = 0;
    for (const k of Object.keys(d)) {
      len += d[k];
      DF[k] = (DF[k] || 0) + 1;
    }
    DOCS.push(d);
    DLEN.push(len || 1);
  });
  const N = CASES.length;
  AVGL = DLEN.reduce((s, x) => s + x, 0) / (N || 1);

  const idf = term => {
    const df = DF[term] || 0;
    return Math.log(1 + (N - df + 0.5) / (df + 0.5));
  };

  function search(queryText, role, topN = 5) {
    const qt = tokens(queryText);
    const rr = roleRoles(role);
    const k1 = 1.5;
    const b = 0.6;
    const res = [];
    for (let i = 0; i < N; i++) {
      const d = DOCS[i];
      let s = 0;
      const hits = [];
      for (const t of Object.keys(qt)) {
        if (!d[t]) continue;
        let w = idf(t) * (d[t] * (k1 + 1)) / (d[t] + k1 * (1 - b + b * DLEN[i] / AVGL));
        const qn = qt[t] > 2 ? 2 : qt[t];
        if (t.charAt(0) === '#') {
          w *= 1.6;
          hits.push(t.slice(1));
        }
        s += w * qn;
      }
      if (s <= 0) continue;
      let roleHit = false;
      if (rr.length) {
        for (const r of CASES[i].roles) if (rr.includes(r)) { roleHit = true; break; }
        if (roleHit) s *= 1.45;
        if (CASES[i].ind === '信息技术与互联网' && rr.includes('技术支持')) s *= 1.15;
      }
      res.push({ i, score: s, hits, roleHit });
    }
    res.sort((a, b2) => b2.score - a.score);
    const top = res.length ? res[0].score : 0;
    return res.slice(0, topN).map(x => {
      const c = CASES[x.i];
      const ratio = top > 0 ? x.score / top : 0;
      return {
        sid: c.sid, t: c.t, pain: c.pain, ind: c.ind, roles: c.roles,
        solution: c.solution, input: c.input, output: c.output, effect: c.effect,
        score: Math.round(c.score * 10) / 10, src: c.src,
        hits: x.hits, roleHit: x.roleHit,
        ratio: Math.round(ratio * 100) / 100,
        rel: ratio >= 0.82 ? '高' : ratio >= 0.58 ? '中' : '低'
      };
    });
  }

  function forActivity(a, role, topN = 5) {
    const q = [a.name, a.description, a.deliverable, a.systems, a.bizObject].join(' ');
    if (!String(q).trim()) return [];
    return search(q, role, topN);
  }

  function forRole(role, desc, topN = 5) {
    const q = [role, desc].join(' ');
    if (!String(q).trim()) return [];
    return search(q, role, topN);
  }

  return {
    libUrl: LIB_URL,
    total: CASES.length,
    entries: CASES,
    search,
    forActivity,
    forRole,
    bySid: sid => CASES.find(c => c.sid === sid) || null
  };
}
