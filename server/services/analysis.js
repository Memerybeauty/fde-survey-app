import {
  active,
  focus,
  confirmedHours,
  total,
  warnings,
  verified,
  proposal,
  direction,
  savingRange,
  levels
} from '../../public/js/model.js';

import {hasDemand} from '../../public/js/requirement-content.js';

export function analyze(surveys, reviews = {}) {
  const tabs = {
    调研概览: [['指标', '结果']],
    人员画像: [
      [
        '调研编号',
        '批次',
        '部门',
        '科室',
        '岗位',
        '工号',
        '姓名',
        '状态',
        '岗位年限',
        '系统',
        'AI 频率',
        '场景',
        '障碍',
        '工具',
        '模型',
        '填写秒数',
        '各阶段秒数',
        '提交时间',
        '无场景原因'
      ]
    ],
    岗位职责: [['调研编号', '职责编号', '职责', '承担情况', '说明', '交付物', '个人年工时']],
    业务活动明细: [
      [
        '调研编号',
        '活动编号',
        '职责编号',
        '工作事项',
        '纳入',
        '周期',
        '次数',
        '年项目数',
        '本人分钟',
        '参与人数',
        '个人年工时',
        '团队估算人时',
        '来源',
        '待核定原因',
        '系统',
        '描述',
        '输入资料',
        '交付物',
        '步骤',
        '类别',
        '重点',
        '确认', '外部参与人员（不含本人）', '参与部门', '业务影响程度'
      ]
    ],
    工作量分析: [
      [
        '调研编号',
        '岗位',
        '姓名',
        '纳入项',
        '已确认个人年工时',
        '待核定项',
        '年度容量',
        '重点项',
        '团队年工时上界'
      ]
    ],
    业务痛点: [['调研编号', '活动编号', '活动', '痛点', '影响']],
    AI需求池: [
      [
        '调研编号',
        '活动编号',
        '需求状态',
        '名称',
        '问题',
        '输入',
        '输出',
        '验收',
        '改善方向',
        '目标',
        '预期',
        '参考案例'
      ]
    ],
    在用AI场景: [
      [
        '调研编号',
        '是否有在用场景',
        '场景序号',
        '场景名称',
        '使用状态',
        '场景内容',
        '关联业务活动',
        '使用范围',
        '使用频率',
        '是否有 SOP',
        'SOP 名称',
        'SOP 关键步骤',
        '产品形态',
        '其他产品形态',
        '是否智能体',
        '是否 Skill',
        '智能体工作方式',
        '是否软硬件结合',
        '软硬件组成',
        '是否嵌入业务系统',
        '嵌入的业务系统',
        '系统集成方式',
        '工具 / 模型 / 平台',
        '实际效果',
        '问题与限制',
        '暂无场景说明'
      ]
    ],
    AI机会评估: [
      [
        '调研编号',
        '活动编号',
        '工作事项',
        '建议方向',
        '个人年工时',
        '预期节省下界',
        '上界',
        '价值分',
        '可行性分',
        '可行性覆盖%',
        '建议',
        '接口',
        '技术',
        '成本可控',
        '评估说明'
      ]
    ],
    共性需求: [['改善方向及产出', '需求数', '岗位数', '覆盖人数', '岗位', '关联调研及活动']],
    数据准备清单: [['调研编号', '活动编号', '系统', '资料', '获取方式', '规则', '涉敏', '类型', '生产写入', '生产系统名称', '字段表', '接口说明']],
    待补充事项: [['调研编号', '岗位', '待补充或核对内容']],
    指标口径: [
      ['指标', '说明'],
      ['个人工时', '按周期折算年次数 × 本人分钟 ÷ 60。待核定值不计入合计。'],
      ['团队人时', '按每人同等投入估算，禁止跨人累加。'],
      ['预期节省', '本人预期区间乘个人工时，50%以上按 50%～100% 展示，非实际收益。'],
      [
        '价值分',
        '节省下界每 120h 得满 30 分，影响 20，重复劳动 15，质量 15，跨岗 10，时效 10。未知收益留空。'
      ],
      ['可行性', '获取 25，规则 20，输入输出 15，接口 15，技术 15，成本 10。仅按已评估权重折算百分制。'],
      ['共性', '按改善方向与输出选项完全相同分组，按工号计人数，同一人多份调研工时可能重复。'],
      ['优先级', '已填齐并自动生成或已确认的场景进入机会评估。价值和可行性均 ≥60 且可行性信息齐备，风险及数据条件满足时建议优先试点。']
    ]
  };
  const timed = surveys.filter((s) => s.seconds > 0);
  const groups = new Map(),
    entries = [];
  for (const s of surveys) {
    const id = s.id,
      c = s.config,
      items = active(s),
      chosen = focus(s);
    tabs.人员画像.push([
      id,
      s.batch,
      s.department,
      s.section,
      s.role,
      s.employeeNo,
      s.name,
      s.status,
      s.years,
      s.systems,
      s.usage,
      s.uses,
      s.blocks,
      s.tools,
      s.models,
      s.seconds,
      s.times,
      s.submittedAt,
      !chosen.length ? s.skip : ''
    ]);
    tabs.工作量分析.push([
      id,
      s.role,
      s.name,
      items.length,
      s.integrated ? total(s) : null,
      items.filter((a) => !confirmedHours(a, c)).length,
      c.days * c.hours,
      chosen.length,
      s.raw?.metrics.totalAnnualHours
    ]);
    for (const d of s.duties)
      tabs.岗位职责.push([
        id,
        d.id,
        d.name,
        d.owner,
        d.desc,
        d.deliverable,
        items.filter((a) => a.duty === d.id).reduce((n, a) => n + (confirmedHours(a, c) || 0), 0)
      ]);
    for (const r of s.requirements || []) {
      if (!hasDemand(r)) continue;
      tabs.AI需求池.push([
        id,
        r.activityId,
        r.complete ? '完整需求' : '待补齐',
        r.name,
        r.problem,
        r.input,
        r.output,
        r.acceptance,
        r.form,
        '',
        '',
        r.refCase?.t
      ]);
      tabs.AI需求池.at(-1).sourceId=r.id;
    }
    const adopted = s.aiScenarioUse === '有' && Array.isArray(s.aiScenarios) ? s.aiScenarios : [];
    if (adopted.length) {
      adopted.forEach((item, i) => {
        const linked = s.activities.find((a) => a.id === item.linkedActivityId)?.name || '';
        tabs.在用AI场景.push([
          id, s.aiScenarioUse || '', i + 1, item.name, item.status, item.content, linked,
          item.scope, item.frequency, item.hasSop, item.sopName, item.sopSteps,
          item.productForms || [], item.productOther, item.isAgent, item.isSkill || '', item.agentMode,
          item.hardwareSoftware, item.hardwareDetails, item.embeddedInSystem,
          item.embeddedSystems, item.integrationMode, item.toolPlatform,
          item.effect, item.limitations, ''
        ]);
      });
    } else {
      tabs.在用AI场景.push([
        id, s.aiScenarioUse || '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', s.noAiScenarioNote || ''
      ]);
    }
    if (!s.integrated) tabs.待补充事项.push([id, s.role, '历史调研，无个人工时确认记录']);
    for (const w of s.integrated ? warnings(s) : []) tabs.待补充事项.push([id, s.role, w]);
    for (const a of s.activities) {
      const yes = items.includes(a),
        h = yes ? confirmedHours(a, c) : null,
        key = [id, a.id];
      tabs.业务活动明细.push([
        ...key,
        a.duty,
        a.name,
        yes ? '是' : '否',
        a.unit,
        a.count,
        a.unit === '每项目' ? a.projects : '',
        a.minutes,
        a.people,
        h,
        yes ? a.teamHours : null,
        s.integrated ? a.source : '历史数据',
        a.reason,
        a.systems,
        a.description,
        a.materials,
        a.deliverable,
        yes && a.focus ? a.steps : [],
        a.category,
        chosen.includes(a) ? '是' : '否',
        a.checked ? '是' : '否', a.participant, a.participantDepartment, a.impact || ''
      ]);
      if (!chosen.includes(a)) continue;
      for (const p of a.pains) tabs.业务痛点.push([...key, a.name, p, a.level]);
      tabs.数据准备清单.push([
        ...key,
        a.systems,
        a.inputs,
        a.access,
        a.rule,
        a.risk,
        a.sensitiveTypes,
        a.production, ...[a.productionSystem,a.productionFields,a.productionApi].map(v=>a.production==='是'?v||'':'')
      ]);
      const card = a.card || proposal(a);
      // Generated boilerplate from a bare "希望改善" click is not user content.
      if (a.card ? !hasDemand({...card,name:card.title}) :
          ![a.actions,a.pains,a.goal,a.response].some(v=>v?.length)) continue;
      tabs.AI需求池.push([
        ...key,
        a.response || '待确认',
        card.title,
        card.problem,
        card.input,
        card.output,
        card.acceptance,
        a.actions,
        a.goal,
        a.benefit,
        a.example
      ]);
      tabs.AI需求池.at(-1).sourceId='focus_'+a.id;
      if (!verified(a)) continue;
      const group = [...a.actions].sort().join('、') + ' / ' + [...a.outputs].sort().join('、');
      if (!groups.has(group)) groups.set(group, { roles: new Set(), people: new Set(), ids: [] });
      const g = groups.get(group);
      g.roles.add(s.role);
      g.people.add(s.employeeNo);
      g.ids.push(key.join('/'));
      entries.push({ key, g, h, a });
    }
  }
  for (const [label, g] of groups)
    tabs.共性需求.push([label, g.ids.length, g.roles.size, g.people.size, [...g.roles], g.ids]);
  for (const { key, g, h, a } of entries) {
    const [low, high] = savingRange(h,a.benefit);
    const value =
      low == null
        ? null
        : Math.round(
            Math.min(30, low / 4) +
              4 * (1 + levels.indexOf(a.level)) +
              (a.pains.some((value) => value.includes('重复劳动')) ? 15 : 0) +
              (a.pains.some((value) => value.includes('容易出错')) || a.goal === '减少错误' ? 15 : 0) +
              (g.roles.size > 1 ? 10 : 0) +
              (a.goal === '提高响应速度' ? 10 : 0)
          );
    const review = reviews[key.join('/')] || {};
    const scores = [
      { 直接获取: 1, 需申请: 0.5, 无法获取: 0 }[a.access],
      { 明确: 1, 部分明确: 0.5, 没有: 0 }[a.rule],
      1,
      review.api,
      review.tech,
      review.cost
    ];
    let coverage = 0,
      sum = 0;
    scores.forEach((v, i) => {
      if (typeof v === 'number') {
        const w = [25, 20, 15, 15, 15, 10][i];
        coverage += w;
        sum += w * v;
      }
    });
    const feasible = Math.round((sum * 100) / coverage),
      kind = direction(a);
    const decision = ['风险专项评估', '数据准备', '待补充调研', '流程优化'].includes(kind)
      ? kind
      : value == null || coverage < 100
        ? '待评估'
        : value >= 60
          ? feasible >= 60
            ? '优先试点'
            : '重点攻关'
          : feasible >= 60
            ? '快速优化'
            : '暂缓';
    tabs.AI机会评估.push([
      ...key,
      a.name,
      kind,
      h,
      low,
      high,
      value,
      feasible,
      coverage,
      decision,
      review.api,
      review.tech,
      review.cost,
      review.note
    ]);
  }
  tabs.调研概览.push(
    ['调研份数', surveys.length],
    ['去重人数', new Set(surveys.map((s) => s.employeeNo).filter(Boolean)).size],
    ['已确认个人年工时合计', +surveys.reduce((n, s) => n + total(s), 0).toFixed(1)],
    [
      '完整需求',
      entries.length +
        surveys.reduce((n, s) => n + (s.requirements || []).filter((r) => hasDemand(r) && r.complete).length, 0)
    ],
    [
      '平均填写分钟',
      timed.length ? +(timed.reduce((n, s) => n + s.seconds, 0) / 60 / timed.length).toFixed(1) : null
    ]
  );
  const seconds = timed
    .filter((s) => s.status === '已提交' && s.seconds > 0)
    .map((s) => s.seconds)
    .sort((a, b) => a - b);
  if (seconds.length) {
    const n = seconds.length;
    const median = (seconds[Math.floor((n - 1) / 2)] + seconds[Math.floor(n / 2)]) / 2;
    tabs.调研概览.push(
      ['提交用时中位数（分钟）', +(median / 60).toFixed(1)],
      ['超过20分钟的提交', seconds.filter((v) => v > 1200).length]
    );
    const stages = ['画像', '工作确认', '工时', '重点场景', '在用场景', '提交'];
    stages.forEach((name, i) =>
      tabs.指标口径.push([
        name + '平均秒数',
        Math.round(
          surveys.filter((s) => s.status === '已提交' && s.seconds > 0).reduce((t, s) => t + (s.times?.[i] || 0), 0) /
            n
        )
      ])
    );
  }
  tabs.指标口径.push([
    '填写时间',
    '前台可见且近期有操作的累计时间，隐藏页面及连续无操作超过90秒后的时段不计。'
  ]);
  return tabs;
}
