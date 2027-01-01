/** Tiny fetch wrapper around the REST API. */
export class ApiError extends Error {
  constructor(message, status, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details || null;
  }
}

async function request(path, options = {}) {
  const { method = 'GET', body, signal } = options;
  const init = { method, headers: {}, signal, keepalive: !!options.keepalive };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, init);
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError('网络连接失败，请确认后端服务正在运行', 0, 'NETWORK');
  }
  const ct = res.headers.get('content-type') || '';
  let data = null;
  if (ct.includes('application/json')) {
    try { data = await res.json(); } catch {
      if (res.ok) throw new ApiError('服务返回的数据格式异常，请重试', res.status, 'INVALID_JSON');
    }
  } else {
    try { data = await res.text(); } catch { /* ignore */ }
  }
  if (!res.ok) {
    const e = data && data.error ? data.error : null;
    throw new ApiError(e?.message || `请求失败（${res.status}）`, res.status, e?.code || 'HTTP_ERROR', e?.details || null);
  }
  return data;
}

export const api = {
  get: (path, opts) => request(path, { ...opts, method: 'GET' }),
  post: (path, body, opts) => request(path, { ...opts, method: 'POST', body: body ?? {} }),
  put: (path, body, opts) => request(path, { ...opts, method: 'PUT', body: body ?? {} }),
  patch: (path, body, opts) => request(path, { ...opts, method: 'PATCH', body: body ?? {} }),
  del: (path, opts) => request(path, { ...opts, method: 'DELETE' })
};

export function exportUrl(id, format) {
  return `/api/surveys/${encodeURIComponent(id)}/export?format=${encodeURIComponent(format)}`;
}
