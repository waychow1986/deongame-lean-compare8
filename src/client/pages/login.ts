import { api } from '../common/api';
import { $, esc } from '../common/format';

const NOTICES: Record<string, [string, string]> = {
  registered: ['success', '注册成功，请用新账号登录。'],
  'auth-required': ['warn', '请先登录。未登录不能进入大厅和房间。'],
  'logged-out': ['info', '你已退出登录。'],
  replaced: ['warn', '你的账号在另一处登录，这里已退出。'],
};

const msg = $('msg');
const u = $('u') as HTMLInputElement;
const p = $('p') as HTMLInputElement;
const submit = $('submit') as HTMLButtonElement;

function show(kind: string, text: string): void {
  const role = kind === 'error' ? 'alert' : 'status';
  msg.innerHTML = `<div class="alert ${kind}" role="${role}">${esc(text)}</div>`;
}

const params = new URLSearchParams(location.search);
const notice = params.get('notice');
if (notice && NOTICES[notice]) show(...NOTICES[notice]);
const prefill = params.get('username');
if (prefill) {
  u.value = prefill;
  p.focus();
} else {
  u.focus();
}

$('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  p.classList.remove('err');
  const username = u.value.trim();
  if (!username || !p.value) {
    show('error', '请填写用户名和密码。');
    return;
  }
  submit.disabled = true;
  submit.textContent = '登录中…';
  const r = await api('POST', '/api/auth/login', { username, password: p.value }, { noAuthRedirect: true });
  submit.disabled = false;
  submit.textContent = '登录';
  if (r.ok) {
    location.href = '/lobby';
    return;
  }
  if (r.code === 'INVALID_CREDENTIALS') {
    show('error', '用户名或密码错误，请重新输入。');
    p.value = '';
    p.classList.add('err');
    p.focus();
  } else {
    show('error', r.message);
  }
});
