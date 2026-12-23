/**
 * Build server/data/roles.json from the workspace knowledge base (kb.js) + curated SRE preset.
 * Usage: node scripts/build-roles.mjs [path/to/kb.js]
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const kbPath = process.argv[2] || '/Users/memery/WorkBuddy/busyman ai/03_tools/scripts/survey_v3/kb.js';

function loadKB() {
  const src = fs.readFileSync(kbPath, 'utf8') + '\n;globalThis.__PROFILES = PROFILES;';
  const ctx = { globalThis: {}, console };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.globalThis.__PROFILES;
}

const act = (o) => ({
  name: '', category: '', description: '',
  hasSop: false, sopType: '', sopName: '', sopSteps: '',
  freqLabel: '中频', freqDesc: '', volatility: '稳定', peak: false,
  monthlyCount: null, minutes: null, people: null,
  standardProcess: true, participant: '', bizObject: '',
  systems: '', dataUsed: '', deliverable: '',
  dataForm: 'export', sensitive: false,
  involved: false, source: 'preset',
  ...o
});

/* ------------------------------------------------------------------ *
 * 1. SRE — curated 20 activities, mirrors the approved prototype data
 * ------------------------------------------------------------------ */
const SRE_ACTIVITIES = [
  act({
    name: '日常巡检与告警值班', category: '系统运维',
    description: '早中晚巡检 Zabbix 大盘，核对主机与核心服务状态，确认告警并按 P1–P3 分级处置',
    hasSop: true, sopType: '个人', sopName: '《核心系统日常巡检 SOP》V2.1',
    sopSteps: '1. 早中晚打开 Zabbix 大盘逐项核对主机与核心服务状态　2. 查看告警队列：确认对象、影响范围、是否重复告警　3. 判定：P1 立即通报并拉起协同；P2 当班处置；P3 记工单　4. 处置后在巡检表记录结论与耗时',
    freqLabel: '高频', freqDesc: '每天 3 次（早中晚巡）', volatility: '稳定', peak: false,
    monthlyCount: 66, minutes: 15, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '服务器与业务系统',
    systems: 'Zabbix、ELK、ITSM', dataUsed: '告警记录、巡检表',
    deliverable: '巡检记录、告警工单', dataForm: 'api', sensitive: false, involved: true
  }),
  act({
    name: '日志集中查询与关联分析', category: '故障处置',
    description: '按时间窗在 ELK 检索错误码，关联主机指标与上下游调用链，输出根因结论',
    hasSop: true, sopType: '个人', sopName: '《日志排查与关联分析 SOP》V1.3',
    sopSteps: '1. 明确故障时间窗与影响接口　2. 在 ELK 按错误码与 traceId 检索日志　3. 关联 Zabbix 主机指标与 CMDB 调用链定位故障域　4. 输出根因结论并登记排查记录',
    freqLabel: '中频', freqDesc: '每周约 3 次，故障高峰期集中', volatility: '波动', peak: true,
    monthlyCount: 12, minutes: 40, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '业务系统与中间件',
    systems: 'ELK、Zabbix、CMDB', dataUsed: '应用日志、错误码、调用链、主机指标',
    deliverable: '根因结论、排查记录', dataForm: 'api', sensitive: false, involved: true
  }),
  act({
    name: '月度 / 季度运行分析报告', category: '数据分析',
    description: '从 Zabbix、ITSM 导表汇总可用率、故障数、工单量，写结论与图表',
    hasSop: false,
    freqLabel: '低频', freqDesc: '每月 1 次，季度末追加', volatility: '稳定', peak: false,
    monthlyCount: 1, minutes: 240, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '核心业务系统运行情况',
    systems: 'Zabbix、ITSM、Excel', dataUsed: '可用率、告警统计、故障数、工单量、变更成功率',
    deliverable: '月度运行分析报告', dataForm: 'export', sensitive: false, involved: true
  }),
  act({
    name: '值班排班与工单分配', category: '协同管理',
    description: '按值班表排班、分发工单并跟踪处理进度，月末统计值班时长',
    hasSop: false,
    freqLabel: '中频', freqDesc: '每周 1 次', volatility: '稳定', peak: false,
    monthlyCount: 4, minutes: 60, people: 1, standardProcess: false,
    participant: '系统规划室', bizObject: '值班安排与运维工单',
    systems: 'ITSM、企业微信、Excel', dataUsed: '值班表、工单记录',
    deliverable: '值班表、工单分配记录', dataForm: 'export', sensitive: false, involved: true
  }),
  act({
    name: '变更发布与回滚执行', category: '系统变更',
    description: '夜间变更窗口执行发布、验证与回滚，确认监控指标正常',
    hasSop: false,
    freqLabel: '低频', freqDesc: '每月 2 次，固定在夜间变更窗口', volatility: '稳定', peak: true,
    monthlyCount: 2, minutes: 35, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '发布平台与业务系统',
    systems: 'Jenkins、GitLab、堡垒机', dataUsed: '变更单、发布版本、验证记录',
    deliverable: '变更单、回滚记录', dataForm: 'export', sensitive: false, involved: false
  }),
  act({
    name: '数据库备份与恢复演练', category: '数据安全',
    description: '每季度组织一次恢复演练，记录演练结果与问题项',
    hasSop: false,
    freqLabel: '低频', freqDesc: '每季度 1 次', volatility: '波动', peak: false,
    monthlyCount: null, minutes: null, people: null, standardProcess: true,
    participant: '系统规划室', bizObject: '核心数据库',
    systems: '备份系统、数据库', dataUsed: '备份任务记录、恢复点',
    deliverable: '恢复演练报告', dataForm: 'apply', sensitive: false, involved: false
  }),
  act({
    name: '证书与域名到期巡检', category: '资产证书',
    description: '每月核对 SSL 证书、域名与维保到期清单，提前通知续期',
    hasSop: false,
    freqLabel: '低频', freqDesc: '每月 1 次', volatility: '稳定', peak: false,
    monthlyCount: null, minutes: null, people: null, standardProcess: true,
    participant: '系统规划室', bizObject: '域名、证书与维保合同',
    systems: '证书台账、资产台账', dataUsed: '证书清单、域名清单、维保到期日',
    deliverable: '到期清单与续期提醒', dataForm: 'export', sensitive: false, involved: false
  }),
  act({
    name: '防火墙策略开通审核', category: '网络与安全',
    description: '核对策略申请五元组是否齐全，查重并检查冲突，给出审核意见',
    hasSop: false,
    freqLabel: '中频', freqDesc: '每周约 2 次', volatility: '波动', peak: false,
    monthlyCount: 8, minutes: 15, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '防火墙策略',
    systems: '防火墙管理后台、ITSM', dataUsed: '策略申请表、现有策略表',
    deliverable: '预检意见、策略开通记录', dataForm: 'apply', sensitive: false, involved: false
  }),
  act({
    name: '漏洞清单分派与跟踪', category: '安全运维',
    description: '按资产归属与漏洞等级分派责任人，跟踪整改并复扫',
    hasSop: false,
    freqLabel: '中频', freqDesc: '每月约 12 次（含复扫跟踪）', volatility: '波动', peak: true,
    monthlyCount: 12, minutes: 20, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '服务器与终端资产',
    systems: '漏洞扫描系统、资产台账', dataUsed: '漏洞清单、资产归属、整改记录',
    deliverable: '漏洞整改台账', dataForm: 'export', sensitive: true, involved: false
  }),
  act({
    name: '堡垒机会话审计抽查', category: '账号权限',
    description: '抽查堡垒机高危命令与会话录屏，标记异常访问并上报',
    hasSop: false,
    freqLabel: '中频', freqDesc: '每周约 2 次', volatility: '稳定', peak: false,
    monthlyCount: 8, minutes: 25, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '运维账号与会话记录',
    systems: '堡垒机', dataUsed: '会话录屏、高危命令日志',
    deliverable: '审计抽查记录', dataForm: 'apply', sensitive: true, involved: false
  }),
  act({
    name: '账号权限申请预检', category: '账号权限',
    description: '核对账号申请的系统、角色与期限，对照权限矩阵判断是否超权',
    hasSop: false,
    freqLabel: '中频', freqDesc: '每月约 4 次', volatility: '稳定', peak: false,
    monthlyCount: 4, minutes: 15, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '账号与权限申请单',
    systems: 'ITSM、AD、权限矩阵', dataUsed: '账号申请单、权限矩阵',
    deliverable: '预检意见', dataForm: 'api', sensitive: false, involved: false
  }),
  act({
    name: '工单分类与派单', category: 'IT 服务台',
    description: '按工单描述判断类别并派给对应处理组，跟踪 SLA 超时',
    hasSop: false,
    freqLabel: '高频', freqDesc: '每个工作日约 3 次', volatility: '波动', peak: true,
    monthlyCount: 60, minutes: 5, people: 2, standardProcess: false,
    participant: '系统规划室', bizObject: '员工 IT 服务工单',
    systems: 'ITSM、企业微信', dataUsed: '工单描述、处理组清单、SLA 时限',
    deliverable: '工单分派记录', dataForm: 'api', sensitive: false, involved: false
  }),
  act({
    name: '故障复盘报告编写', category: '故障处置',
    description: '从工单、群消息与监控事件拼故障时间线，撰写复盘报告与改进项',
    hasSop: false,
    freqLabel: '低频', freqDesc: '每月约 2 次', volatility: '波动', peak: false,
    monthlyCount: 2, minutes: 60, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '故障事件与复盘材料',
    systems: 'ITSM、ELK、文档', dataUsed: '故障工单、群消息、监控事件',
    deliverable: '故障复盘报告', dataForm: 'export', sensitive: false, involved: false
  }),
  act({
    name: '等保与审计材料准备', category: '合规审计',
    description: '整理制度、记录与截图，编制等保测评整改材料',
    hasSop: false,
    freqLabel: '低频', freqDesc: '每月约 2 次（测评期集中）', volatility: '季节性强', peak: true,
    monthlyCount: 2, minutes: 120, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '等保测评与审计材料',
    systems: '文档、共享盘、截图工具', dataUsed: '安全制度、审计记录、整改证据',
    deliverable: '整改材料', dataForm: 'export', sensitive: true, involved: false
  }),
  act({
    name: '备份成功率日报检查', category: '备份容灾',
    description: '每日检查备份任务结果，对失败任务归类并提醒责任人重跑',
    hasSop: false,
    freqLabel: '高频', freqDesc: '每个工作日 1 次', volatility: '稳定', peak: false,
    monthlyCount: 22, minutes: 6, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '备份任务与恢复点',
    systems: '备份系统', dataUsed: '备份任务列表、成功率、失败原因',
    deliverable: '备份日报', dataForm: 'export', sensitive: false, involved: false
  }),
  act({
    name: '服务器资产台账盘点', category: '资产管理',
    description: '从虚拟化与 CMDB 导出清单，与资产 Excel 逐项核对并补齐字段',
    hasSop: false,
    freqLabel: '低频', freqDesc: '每月 1 次', volatility: '稳定', peak: false,
    monthlyCount: 1, minutes: 90, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '服务器与虚拟化资源',
    systems: 'CMDB、虚拟化平台、资产台账', dataUsed: '主机清单、配置项、资产 Excel',
    deliverable: '资产盘点差异表', dataForm: 'export', sensitive: false, involved: false
  }),
  act({
    name: '机房巡检与动环检查', category: '基础设施',
    description: '现场巡检机房温湿度、UPS、门禁与漏水告警，登记异常',
    hasSop: false,
    freqLabel: '高频', freqDesc: '每个工作日 1 次', volatility: '稳定', peak: false,
    monthlyCount: 30, minutes: 8, people: 1, standardProcess: false,
    participant: '系统规划室', bizObject: '机房基础设施',
    systems: '动环监控、机房巡检表', dataUsed: '温湿度、UPS 状态、告警记录',
    deliverable: '机房巡检记录', dataForm: 'apply', sensitive: false, involved: false
  }),
  act({
    name: '网络设备健康检查', category: '网络运维',
    description: '检查核心交换机、防火墙与 VPN 设备状态、端口利用率与日志',
    hasSop: false,
    freqLabel: '低频', freqDesc: '每月约 4 次', volatility: '稳定', peak: false,
    monthlyCount: 4, minutes: 30, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '网络设备与链路',
    systems: '网络管理平台、防火墙', dataUsed: '端口利用率、设备日志、链路状态',
    deliverable: '网络健康检查记录', dataForm: 'apply', sensitive: false, involved: false
  }),
  act({
    name: '文档与 SOP 更新归档', category: '知识交接',
    description: '维护运维 SOP、操作手册与交接文档，更新知识库目录',
    hasSop: false,
    freqLabel: '低频', freqDesc: '每月约 3 次', volatility: '波动', peak: false,
    monthlyCount: 3, minutes: 30, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '运维文档与知识库',
    systems: '共享盘、知识库', dataUsed: '历史 SOP、操作记录、交接清单',
    deliverable: 'SOP 文档、知识库更新记录', dataForm: 'export', sensitive: false, involved: false
  }),
  act({
    name: '临时数据提取协助', category: '协同支持',
    description: '按业务方需求从数据库或系统导出口径数据，整理成表并回复',
    hasSop: false,
    freqLabel: '中频', freqDesc: '每月约 6 次', volatility: '波动', peak: false,
    monthlyCount: 6, minutes: 15, people: 1, standardProcess: true,
    participant: '系统规划室', bizObject: '业务数据查询请求',
    systems: '数据库、业务系统、Excel', dataUsed: '业务数据、查询口径',
    deliverable: '数据提取结果表', dataForm: 'apply', sensitive: false, involved: false
  })
];

const sre = {
  id: 'sre',
  label: '系统运维工程师',
  tagline: '基础设施与业务系统稳定运行',
  names: ['系统运维', '运维工程师', '系统管理员', 'IT运维', '基础架构', '运维'],
  keywords: ['运维', '监控', '告警', '巡检', '服务器', '机房', '网络', '备份', '值班', '故障', '变更', '发布', '堡垒机', '权限', '数据库', '漏洞', '等保', '工单', '容灾', '域名', '证书'],
  deptHint: '系统规划室',
  positioning: '负责公司核心业务系统与基础环境的稳定运行：通过日常巡检、告警值班、故障处置与变更发布，保障业务连续性与可用率。',
  duties: [
    { name: '日常巡检与告警值班', desc: '早中晚巡检 Zabbix 大盘，核对主机与核心服务状态，确认告警并按 P1–P3 分级处置', deliverable: '巡检记录、告警工单' },
    { name: '系统故障排查与处置', desc: '按时间窗查日志与指标，圈定主机 / 应用 / 网络 / 数据库，给出根因结论与处置建议', deliverable: '根因结论、复盘记录' },
    { name: '变更发布与回滚', desc: '夜间变更窗口执行发布、验证与回滚，确认监控指标恢复正常', deliverable: '变更单、回滚记录' },
    { name: '月度运行分析', desc: '汇总可用率、故障数、工单量与变更成功率，输出图表与结论初稿', deliverable: '月度运行分析报告' }
  ],
  activities: SRE_ACTIVITIES
};

/* ------------------------------------------------------------------ *
 * 2. Other roles — converted from kb.js function / scenario templates
 * ------------------------------------------------------------------ */
const BIZ_OBJECT = {
  content: '内容账号与选题素材',
  ecommerce: '商品、店铺与营销活动',
  generic: '部门日常业务事项'
};
const CAT_OVERRIDE = {
  content: { c_topic: '选题策划', c_copy: '内容创作', c_produce: '素材制作', c_publish: '账号运营', c_review_data: '数据复盘', c_audit: '合规审核' },
  ecommerce: { e_sku: '商品运营', e_camp: '活动策划', e_ad: '投放运营', e_report: '数据分析', e_cs: '客户服务', e_stock: '库存协同' },
  generic: { g_info: '信息收集', g_write: '文稿产出', g_data: '数据报表', g_flow: '流程协同', g_ledger: '台账管理', g_reply: '沟通答复' }
};

function convertProfile(p) {
  const sysMap = Object.fromEntries(p.systems.map(s => [s.id, s]));
  const dataRank = { api: 4, export: 3, apply: 2, none: 1 };
  const activities = [];
  for (const fn of p.functions) {
    const n = Math.max(1, fn.ai.length);
    const totalMin = fn.flow.reduce((s, x) => s + (x[3] || 0), 0);
    const sysList = fn.sys.map(id => sysMap[id]).filter(Boolean);
    const bestData = sysList.map(s => s.data).sort((a, b) => dataRank[b] - dataRank[a])[0] || 'none';
    const systems = sysList.map(s => s.name).join('、');
    const dataUsed = sysList.map(s => s.assets).filter(Boolean).join('；');
    const flowSteps = fn.flow.map((s, i) => `${i + 1}. ${s[0]}：${s[1]}（依据：${s[2]}，约 ${s[3]} 分钟）`).join('　');
    fn.ai.forEach((a, i) => {
      const monthly = Math.max(1, Math.round(fn.freq / n));
      const minutes = Math.max(5, Math.round(totalMin / n));
      const flags = a.flags || {};
      const sensitive = !!(flags.sensitive || flags.patient || flags.price || flags.medFact || flags.medical || flags.publish);
      activities.push(act({
        name: a.t,
        category: CAT_OVERRIDE[p.id]?.[fn.id] || fn.name,
        description: a.desc,
        hasSop: i === 0 && a.rate >= 0.45,
        sopType: '团队',
        sopName: i === 0 ? `《${fn.name} SOP》` : '',
        sopSteps: i === 0 ? flowSteps : '',
        freqLabel: monthly >= 15 ? '高频' : monthly >= 4 ? '中频' : '低频',
        freqDesc: `每月约 ${monthly} 次（按「${fn.name}」均摊）`,
        volatility: '波动',
        peak: false,
        monthlyCount: monthly,
        minutes,
        people: fn.people,
        standardProcess: true,
        participant: '本岗位',
        bizObject: BIZ_OBJECT[p.id] || '业务事项',
        systems,
        dataUsed,
        deliverable: a.out,
        dataForm: bestData,
        sensitive,
        involved: true,
        source: 'preset'
      }));
    });
  }
  return {
    id: p.id,
    label: p.label,
    tagline: p.tagline,
    names: p.names || [p.label],
    keywords: p.keywords || [],
    deptHint: '',
    positioning: p.mission,
    duties: p.functions.map(fn => ({
      name: fn.name,
      desc: fn.duty,
      deliverable: fn.ai[0]?.out || (fn.flow?.[fn.flow.length - 1]?.[0] || '')
    })),
    activities
  };
}

const kb = loadKB();
const kbRoles = kb.filter(p => p.id !== 'sre').map(convertProfile);

// 顾问运维室 6 岗位（2026-12-21 内容拆解，同构直接并入；见 server/data/consult-ops-roles-preset.json）
const consultOpsPath = path.join(root, 'server', 'data', 'consult-ops-roles-preset.json');
let consultOps = [];
if (fs.existsSync(consultOpsPath)) {
  const raw = JSON.parse(fs.readFileSync(consultOpsPath, 'utf8'));
  consultOps = (raw.roles || []).map(r => ({
    qualifications: r.qualifications, notice: r.notice,
    id: r.id, label: r.label, tagline: r.tagline, names: r.names || [r.label],
    keywords: r.keywords || [], deptHint: r.deptHint || '',
    positioning: r.positioning || '', duties: r.duties || [], activities: r.activities || []
  }));
  const dup = consultOps.filter(r => kbRoles.some(k => k.id === r.id) || r.id === sre.id);
  if (dup.length) throw new Error('consult-ops preset id conflict: ' + dup.map(r => r.id).join(', '));
} else {
  console.warn('WARN consult-ops-roles-preset.json not found, skipped');
}
const roles = [sre, ...kbRoles, ...consultOps];

const meta = {
  roles,
  officeTools: ['Excel', 'Word', 'PPT', 'WPS', '企业微信', '飞书'],
  aiTools: ['Workbuddy', 'Cursor', '豆包', '通义'],
  models: ['Deepseek', 'Kimi', '通义千问', '文心'],
  departments: ['系统运维部', '系统运维部 · 顾问运维室', '系统规划室', '市场部', '电商一部', '信息部', '质量部', '生产部', '财务部', '人力资源部'],
  categories: [
    '系统运维', '故障处置', '数据分析', '协同管理', '系统变更', '数据安全', '资产证书',
    '网络与安全', '安全运维', '账号权限', 'IT 服务台', '合规审计', '备份容灾', '资产管理',
    '基础设施', '网络运维', '知识交接', '协同支持',
    '选题策划', '内容创作', '素材制作', '账号运营', '数据复盘', '合规审核',
    '商品运营', '活动策划', '投放运营', '客户服务', '库存协同',
    '信息收集', '文稿产出', '数据报表', '流程协同', '台账管理', '沟通答复',
    '其他'
  ],
  freqLabels: ['高频', '中频', '低频'],
  volatilityOptions: ['稳定', '波动', '季节性强'],
  dataForms: [
    { value: 'api', label: '系统可导出(API)' },
    { value: 'export', label: '可导出文件' },
    { value: 'apply', label: '需申请 / 走流程' },
    { value: 'none', label: '不可得' }
  ],
  sopTypes: ['个人', '团队'],
  forms: ['AI 助手 / 问答', '批处理 Agent', '嵌入系统自动化', '数据分析'],
  thresholds: { minAnnualHours: 40, p0: 120, p1: 60 }
};

const out = path.join(root, 'server', 'data', 'roles.json');
fs.writeFileSync(out, JSON.stringify(meta, null, 2));
console.log('Wrote', out, '| roles:', roles.map(r => `${r.id}(${r.duties.length}d/${r.activities.length}a)`).join(', '));
