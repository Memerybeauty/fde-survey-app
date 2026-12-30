import { api } from './api.js';

export const sessionUrl = '/api/admin/session';
let pending;

export function verifyAdmin() {
  if (!pending) pending = authenticate().finally(() => { pending = null; });
  return pending;
}

async function authenticate() {
  try {
    return await api.get(sessionUrl);
  } catch (err) {
    return new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.className = 'admin-dialog';
      dialog.setAttribute('aria-labelledby', 'admin-title');
      dialog.innerHTML = `<form>
        <h2 id="admin-title">管理密码验证</h2>
        <p>验证后可访问调研分析和基础数据，2 小时内无需重复输入。</p>
        <label class="field"><span class="field__label">管理密码</span>
          <input class="input" type="password" autocomplete="current-password" required autofocus>
        </label>
        <div role="alert"></div>
        <footer><button type="button" class="btn btn--ghost">取消</button>
          <button class="btn btn--primary" type="submit">验证</button></footer>
      </form>`;
      document.body.append(dialog);
      const form = dialog.querySelector('form');
      const input = form.querySelector('input');
      const alert = form.querySelector('[role=alert]');
      const submit = form.querySelector('[type=submit]');
      const cancel = form.querySelector('[type=button]');
      let result = null;
      if (err.status !== 401) alert.textContent = err.message;
      if (err.code === 'ADMIN_DISABLED') input.disabled = submit.disabled = true;
      cancel.onclick = () => dialog.close();
      dialog.oncancel = event => { if (cancel.disabled) event.preventDefault(); };
      dialog.onclose = () => {
        dialog.remove();
        resolve(result);
      };
      form.onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled) return;
        cancel.disabled = submit.disabled = true;
        alert.textContent = '';
        try {
          result = await api.post(sessionUrl, { password: input.value });
          dialog.close();
        } catch (error) {
          alert.textContent = error.message;
          input.focus();
        } finally {
          input.value = '';
          cancel.disabled = submit.disabled = false;
        }
      };
      dialog.showModal();
    });
  }
}
