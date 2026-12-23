import { defaults, newActivity } from '../../public/js/model.js';

// Duty numbers follow the six V1.1 descriptions. Stable IDs survive display-name edits.
const links = {
  consult_deputy: [1, 1, 2, 2, 3, 3, 4, 4, 5, 5],
  consult_oa: [1, 2, 2, 2, 3, 3, 4, 5, 5],
  consult_special: [1, 2, 2, 2, 3, 1, 3, 2, 2, 4],
  consult_mes: [1, 1, 1, 2, 2, 2, 3],
  ops_consultant: [4, 4, 1, 4, 4, 6, 3, 5, 5, 2, 6],
  consult_intern: [1, 1, 1, 2, 2, 3, 3]
};
// Only activity fields editable in the shared modal may override role defaults.
export const detailKeys = ['hasSop','sopType','sopName','sopSteps','freqLabel','freqDesc',
  'volatility','peak','standardProcess','participant','participantDepartment','bizObject','dataForm','sensitive'];
export function detailsFor(activity) {
  return Object.fromEntries(detailKeys.filter(k => activity[k] != null).map(k => [k, activity[k]]));
}
export function catalog(service) {
  const templates = service.roles
    .filter((r) => links[r.id])
    .map((r) => {
      const duties = r.duties.map((d, i) => ({ ...d, id: r.id + '-d' + (i + 1) }));
      const activities = r.activities.map((a, i) => {
        const duty = duties[links[r.id][i] - 1].id;
        const text = a.name;
        const hints = /文档|手册|归档|培训/.test(text)
          ? ['资料整理', '编写文档']
          : /测试|配置|迁移|更新/.test(text)
            ? ['系统配置', '测试核对']
            : ['沟通确认', '跟踪反馈'];
        return {
          ...newActivity(r.id + '-a' + (i + 1), duty, text),
          details: detailsFor(a),
          description: a.description,
          category: a.category,
          systems: a.systems || '',
          materials: a.dataUsed || '',
          deliverable: a.deliverable || '',
          hints,
          count: a.monthlyCount ?? '',
          minutes: a.minutes ?? '',
          people: a.people || 1,
          source: a.minutes ? '模板核定' : '本人估算',
          preset: true
        };
      });
      return {
        id: r.id,
        label: r.label,
        positioning: r.positioning,
        qualifications: r.qualifications,
        notice: r.notice,
        duties,
        activities,
        systems: defaults.systems.filter((sys) => activities.some((a) => a.systems.includes(sys)))
      };
    });
  const {officeTools,aiTools,models,dataForms,departments} = service.meta;
  return { ...defaults, templates, officeTools, aiTools, models, dataForms,
    departments: [...new Set(departments.map(d=>d.split(' · ')[0]))],
    baseRoles: service.roles.filter(r=>!links[r.id]).map(({id,label})=>({id,label})),
    roleDepartments: Object.fromEntries(service.roles.map(r=>[r.id, r.deptHint ? [r.deptHint.split(' · ')[0]] :
      ({content:['市场部','信息部'], ecommerce:['电商一部']}[r.id] || [])])),
    categories:['业务运营','内容策划','系统运维','项目管理','数据分析','协同管理','合规审核','其他'],
    usage:['从未使用','偶尔','每周','每天','固定工作流程'],
    uses:['查询资料','编写文档','数据分析','生成方案','编程','知识问答','自动化','其他'],
    blocks:['不知用途','不熟悉方法','准确性不足','数据限制','缺少工具','系统集成困难','暂无障碍']
  };
}
