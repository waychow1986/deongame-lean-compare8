import { describe, it, expect } from 'vitest';
import { validateRegistration, usernameKey } from '../../../src/server/auth/validate.js';
import { hashPassword, verifyPassword } from '../../../src/server/auth/password.js';
import { newSessionToken, hashToken } from '../../../src/server/auth/session.js';

describe('注册校验（FR-002）', () => {
  it('合法的用户名与密码通过', () => {
    expect(validateRegistration({ username: '小明_01', password: '123456', confirmPassword: '123456' })).toEqual({});
    expect(validateRegistration({ username: 'abc', password: 'x'.repeat(32), confirmPassword: 'x'.repeat(32) })).toEqual({});
  });
  it('用户名 3～16 个字符（中文按一个字符算）', () => {
    expect(validateRegistration({ username: 'ab', password: '123456', confirmPassword: '123456' }).username).toBeTruthy();
    expect(validateRegistration({ username: '一二三四五六七八九十一二三四五六', password: '123456', confirmPassword: '123456' })).toEqual({});
    expect(validateRegistration({ username: 'a'.repeat(17), password: '123456', confirmPassword: '123456' }).username).toBeTruthy();
  });
  it('用户名只能用中文、英文字母、数字和下划线', () => {
    for (const u of ['ab c', 'ab-c', 'abc!', 'ａｂｃ', 'abc\u{1F600}']) {
      expect(validateRegistration({ username: u, password: '123456', confirmPassword: '123456' }).username).toBeTruthy();
    }
  });
  it('密码 6～32 位，确认密码一致', () => {
    const r = validateRegistration({ username: 'abcd', password: '12345', confirmPassword: '1234' });
    expect(r.password).toBe('密码长度为 6～32 位');
    expect(r.confirmPassword).toBe('两次输入的密码不一致');
    expect(validateRegistration({ username: 'abcd', password: 'x'.repeat(33), confirmPassword: 'x'.repeat(33) }).password).toBeTruthy();
  });
  it('判重不区分英文大小写（A-01）', () => {
    expect(usernameKey('Tom')).toBe(usernameKey('tom'));
  });
});

describe('口令哈希', () => {
  it('正确口令验证通过，错误口令不通过，哈希带随机盐', async () => {
    const h1 = await hashPassword('secret1');
    const h2 = await hashPassword('secret1');
    expect(h1).not.toBe(h2);
    expect(h1.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(await verifyPassword('secret1', h1)).toBe(true);
    expect(await verifyPassword('secret2', h1)).toBe(false);
    expect(await verifyPassword('secret1', 'garbage')).toBe(false);
  });
});

describe('会话令牌', () => {
  it('令牌随机，库里只存 SHA-256', () => {
    const a = newSessionToken();
    expect(a).not.toBe(newSessionToken());
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(a)).not.toContain(a);
  });
});
