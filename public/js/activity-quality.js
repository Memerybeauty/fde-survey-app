// Content quality is independent of estimated hours and AI feasibility.
export const canonical = value => String(value || '').normalize('NFKC').toLowerCase()
  .replace(/^\s*\d+[.、）)]/u,'').replace(/[\s\p{P}]/gu,'');
export function meaningful(value) {
  return typeof value==='string' && !!canonical(value) && !/^(无|暂无|待定|不适用|未填写|未命名业务活动|其他|na|null)$/.test(canonical(value));
}

export function actionable(name) {
  const n=canonical(name).replace(/^(主要负责|负责|每日|每天|每周|每月|定期)/,'');
  return meaningful(name) && n.length>=4 &&
    /准备(?!度)|核对|核查|查证|审核|审查|审计检查|巡检|处理|处置|维护|记录|管理|审批|分析|撰写|编写|编制|编辑|整理|生成|制作|输出|提交|交付|复盘|评估|设计|开发|测试|验收|跟进|协调|协同|沟通|确认|提取|校验|检查|复核|汇总|监控|排查|修复|更新|执行|配置|发布|推广|策划|选题|剪辑|收集|调研|筛选|挖掘|建立|搭建|推动|跟踪|培训|解答|回复|导出|导入|比对|对账|备份|部署|优化|清洗|标注|归档|评审|验证|申报|报送|分配|预警|统计|拆解|实施|制定|构建|评测|上线|运营|对接|同步|汇报|排期|交接|回访|匹配|计算|登记|反馈/.test(n);
}

export function qualityActivities(rows) {
  const best=new Map();
  for (const a of rows) {
    const key=canonical(a.name);
    const detail=meaningful(a.description) && canonical(a.description)!==key && canonical(a.description).length>=8;
    const output=meaningful(a.deliverable) && canonical(a.deliverable)!==key;
    if (!meaningful(a.name) || !(actionable(a.name) || (detail && actionable(a.description))) ||
        !(detail || output || a.hoursFilled)) continue;
    const score=4*Number(output)+2*Number(detail)+Number(!!a.hoursFilled);
    if (!best.has(key) || best.get(key).score<score) best.set(key,{a,score});
  }
  return [...best.values()].map(v=>v.a);
}
