import { badRequest } from '../errors.js';

const USAGE = ['从未使用', '偶尔', '每周', '每天', '固定工作流程'];

const uniqueText = (list) => [...new Set((Array.isArray(list) ? list : []).map((v) => String(v ?? '').trim()).filter(Boolean))];

function departmentOf(value) {
  return String(value || '').split(' · ')[0].trim();
}

function baseRoles(service) {
  return service.roles.map((role) => ({
    id: role.id,
    label: role.label,
    names: uniqueText([role.label, ...(role.names || [])]),
    deptHint: departmentOf(role.deptHint)
  }));
}

function baseRoleDepartments(service, departments) {
  const allowed = new Set(departments);
  return Object.fromEntries(service.roles.map((role) => {
    const configured = role.deptHint ? [departmentOf(role.deptHint)] : [];
    const fallback = {
      content: ['市场部', '信息部'],
      ecommerce: ['电商一部']
    }[role.id] || [];
    return [role.id, uniqueText(configured.length ? configured : fallback).filter((d) => allowed.has(d))];
  }));
}

export function baseSettings(service) {
  const meta = service.meta;
  const departments = uniqueText((meta.departments || []).map(departmentOf));
  const roles = baseRoles(service);
  return {
    schemaVersion: 3,
    department: departments.includes('信息中心') ? '信息中心' : departments[0] || '',
    section: '顾问运维室',
    batch: '顾问运维室首轮',
    target: 0,
    days: 250,
    weeks: 50,
    hours: 8,
    aiTools: uniqueText(meta.aiTools),
    models: uniqueText(meta.models),
    usage: [...USAGE],
    departments,
    roles,
    roleDepartments: baseRoleDepartments(service, departments)
  };
}

export function normalizeSettings(saved, service) {
  const base = baseSettings(service);
  if (!saved || typeof saved !== 'object') return base;
  const departments = uniqueText(saved.departments).length ? uniqueText(saved.departments) : base.departments;
  const allowedDepartments = new Set(departments);

  let roles;
  if (saved.schemaVersion === 3 && Array.isArray(saved.roles)) {
    roles = saved.roles.map((role) => ({
      id: String(role?.id || '').trim(),
      label: String(role?.label || '').trim(),
      names: uniqueText(role?.names),
      deptHint: departmentOf(role?.deptHint)
    })).filter((role) => role.id && role.label);
  } else {
    roles = base.roles.map((role) => ({ ...role, names: [...role.names] }));
    for (const template of Array.isArray(saved.templates) ? saved.templates : []) {
      const id = String(template?.id || '').trim();
      const label = String(template?.label || '').trim();
      if (!id || !label || roles.some((role) => role.id === id || role.label === label)) continue;
      roles.push({ id, label, names: [label], deptHint: '' });
    }
  }
  if (!roles.length) roles = base.roles;

  const roleIds = new Set(roles.map((role) => role.id));
  const roleDepartments = {};
  for (const role of roles) {
    const configured = Array.isArray(saved.roleDepartments?.[role.id])
      ? saved.roleDepartments[role.id]
      : base.roleDepartments[role.id] || [];
    roleDepartments[role.id] = uniqueText(configured).filter((dept) => allowedDepartments.has(dept));
  }

  const pick = (key, fallback) => Array.isArray(saved[key]) && uniqueText(saved[key]).length
    ? uniqueText(saved[key])
    : fallback;
  const defaultDepartment = allowedDepartments.has(saved.department)
    ? saved.department
    : allowedDepartments.has('信息中心') ? '信息中心' : departments[0];

  return {
    schemaVersion: 3,
    department: defaultDepartment,
    section: String(saved.section ?? base.section).trim(),
    batch: String(saved.batch ?? base.batch).trim(),
    target: Number.isFinite(Number(saved.target)) ? Number(saved.target) : base.target,
    days: Number.isFinite(Number(saved.days)) ? Number(saved.days) : base.days,
    weeks: Number.isFinite(Number(saved.weeks)) ? Number(saved.weeks) : base.weeks,
    hours: Number.isFinite(Number(saved.hours)) ? Number(saved.hours) : base.hours,
    aiTools: pick('aiTools', base.aiTools),
    models: pick('models', base.models),
    usage: pick('usage', base.usage),
    departments,
    roles,
    roleDepartments
  };
}

const text = (value) => typeof value === 'string' && !!value.trim();
const list = (value) => Array.isArray(value) && value.every(text);
const uniqueList = (value) => list(value) && new Set(value).size === value.length;

export function validateSettings(config, service) {
  const base = baseSettings(service);
  if (!config || config.schemaVersion !== 3) throw badRequest('基础数据格式已更新，请刷新页面后重试');
  if (![config.section, config.batch].every(text)) throw badRequest('科室或批次不能为空');
  if (!Number.isInteger(config.target) || config.target < 0) throw badRequest('目标人数必须为非负整数');
  for (const [value, max] of [[config.days, 366], [config.weeks, 53], [config.hours, 24]])
    if (!Number.isFinite(value) || value <= 0 || value > max) throw badRequest('折算标准无效');
  if (!uniqueList(config.departments) || !config.departments.length) throw badRequest('部门列表不能为空');
  if (!config.departments.includes(config.department)) throw badRequest('默认部门必须来自部门列表');
  for (const key of ['aiTools', 'models', 'usage']) {
    if (!uniqueList(config[key]) || !config[key].length) throw badRequest(`${key} 选项不能为空或重复`);
  }
  if (!Array.isArray(config.roles) || !config.roles.length) throw badRequest('至少保留一个岗位');
  const roleIds = new Set();
  const labels = new Set();
  for (const role of config.roles) {
    if (!text(role?.id) || !text(role?.label) || !Array.isArray(role.names)) throw badRequest('岗位名称格式不正确');
    const label = role.label.trim();
    if (roleIds.has(role.id) || labels.has(label)) throw badRequest('岗位编号或名称不能重复');
    if (service.roles.some((item) => item.id !== role.id && [item.label, ...(item.names || [])].includes(label)))
      throw badRequest('岗位名称与系统标准岗位重复');
    roleIds.add(role.id);
    labels.add(label);
  }
  if (!config.roleDepartments || typeof config.roleDepartments !== 'object' || Array.isArray(config.roleDepartments))
    throw badRequest('岗位与部门关系格式不正确');
  for (const id of Object.keys(config.roleDepartments)) {
    if (!roleIds.has(id) || !Array.isArray(config.roleDepartments[id]) ||
        config.roleDepartments[id].some((dept) => !config.departments.includes(dept)))
      throw badRequest('岗位关联的部门不存在');
  }
  return config;
}
