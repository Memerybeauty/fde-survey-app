// Local application examples based on public WorkBuddy materials, not customer performance claims.
const marketing='https://www.workbuddy.cn/enterprise/solutions/role-marketing';
export const officialCases = {
  405: {
    src: marketing, official:true,
    input:'平台内容数据、竞品链接、目标受众、稿件草案和可引用的原始报告。',
    solution:'先统一多平台指标口径，将同一事件的报道合并。按热度变化和受众相关性筛选选题，对比竞品角度。随后逐条提取稿件中的数字和事实，回查原始出处，标出数据时间、口径差异及缺失证据。',
    output:'选题短名单（角度、理由、参考链接）和核查表（原句、证据、疑点、修改建议）。',
    effect:'编辑可直接按疑点复核。找不到来源的内容保留待核标记，发布前由人工确认。'
  },
  163: {
    src:marketing, official:true,
    input:'近一周的行业资讯、历史选题和各渠道互动数据。',
    solution:'按主题聚合资讯，剔除重复报道，与历史内容对比，按渠道整理新角度及支持材料。',
    output:'可按周更新的选题表，包含目标读者、标题、素材来源、推荐渠道和待核事实。',
    effect:'策划会可基于同一份清单选择方向并分派撰稿任务。'
  },
  137: {
    src:'https://www.workbuddy.cn/enterprise/solutions/role-product', official:true,
    input:'需求说明、角色权限表、验收标准和变更记录。',
    solution:'按需求编号提取业务规则，区分正常路径、边界条件与异常操作，标注缺少验收依据的规则。',
    output:'需求与用例对照表，列出前置条件、步骤、预期结果和待澄清项。',
    effect:'业务人员核对覆盖范围，测试人员补齐例外情况后执行。'
  },
  41: {
    src:'https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Practice-Cases/Practice-Three', official:true,
    input:'本期和上期 Excel 明细、指标口径、已有报告模板。',
    solution:'统一字段并检查缺失值，汇总分组指标，对比两期变化，标记异常并回链到明细。',
    output:'含趋势图、差异清单和待核原因的报告草稿。',
    effect:'负责人可追溯异常数据，确认原因后再发布报告。'
  }
};
