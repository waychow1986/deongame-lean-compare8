import { api } from '../common/api';
import { $, esc } from '../common/format';

const fields: Record<string, { input: HTMLInputElement; err: HTMLElement }> = {
  username: { input: $('u') as HTMLInputElement, err: $('uerr') },
  password: { input: $('p') as HTMLInputElement, err: $('perr') },
  confirmPassword: { input: $('p2') as HTMLInputElement, err: $('p2err') },
};
const submit = $('submit') as HTMLButtonElement;
const USERNAME_RE = /^[\p{Script=Han}A-Za-z0-9_]{3,16}$/u;

function clear(): void {
  for (const f of Object.values(fields)) {
    f.err.textContent = '';
    f.input.classList.remove('err');
    f.input.removeAttribute('aria-invalid');
  }
  $('msg').innerHTML = '';
}

function setErr(name: string, m: string): void {
  const f = fields[name];
  if (!f) return;
  f.err.textContent = m;
  f.input.classList.add('err');
  f.input.setAttribute('aria-invalid', 'true');
}

fields.username.input.focus();

$('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  clear();
  const username = fields.username.input.value.trim();
  const password = fields.password.input.value;
  const confirmPassword = fields.confirmPassword.input.value;
  let bad = false;
  if (!USERNAME_RE.test(username)) {
    setErr('username', '用户名为 3～16 个字符，只能用中文、英文字母、数字和下划线');
    bad = true;
  }
  const plen = [...password].length;
  if (plen < 6 || plen > 32) {
    setErr('password', '密码长度为 6～32 位');
    bad = true;
  }
  if (password !== confirmPassword) {
    setErr('confirmPassword', '两次输入的密码不一致');
    bad = true;
  }
  if (bad) return;
  submit.disabled = true;
  submit.textContent = '注册中…';
  const r = await api('POST', '/api/auth/register', { username, password, confirmPassword }, { noAuthRedirect: true });
  submit.disabled = false;
  submit.textContent = '注册';
  if (r.ok) {
    location.href = '/login?notice=registered&username=' + encodeURIComponent(username);
    return;
  }
  const fe = (r.details.fields ?? {}) as Record<string, string>;
  if (Object.keys(fe).length) {
    for (const [k, v] of Object.entries(fe)) setErr(k, r.code === 'USERNAME_TAKEN' ? `用户名“${username}”已被占用，请换一个。` : v);
  } else {
    $('msg').innerHTML = `<div class="alert error" role="alert">${esc(r.message)}</div>`;
  }
});
