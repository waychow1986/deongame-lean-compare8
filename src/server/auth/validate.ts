export interface RegistrationInput {
  username: string;
  password: string;
  confirmPassword: string;
}

export const USERNAME_RE = /^[\p{Script=Han}A-Za-z0-9_]{3,16}$/u;
export const MSG_USERNAME = '用户名为 3～16 个字符，只能用中文、英文字母、数字和下划线';
export const MSG_PASSWORD = '密码长度为 6～32 位';
export const MSG_CONFIRM = '两次输入的密码不一致';

/** 返回 {字段: 提示}；全部合格时为空对象（FR-002）。 */
export function validateRegistration(input: RegistrationInput): Record<string, string> {
  const errs: Record<string, string> = {};
  if (!USERNAME_RE.test(input.username)) errs.username = MSG_USERNAME;
  const plen = [...input.password].length;
  if (plen < 6 || plen > 32) errs.password = MSG_PASSWORD;
  if (input.password !== input.confirmPassword) errs.confirmPassword = MSG_CONFIRM;
  return errs;
}

/** 不区分英文大小写判重（A-01）。 */
export function usernameKey(username: string): string {
  return username.toLowerCase();
}
