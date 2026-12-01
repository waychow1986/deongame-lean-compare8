/** 千分位，负数带 -（FR-063）。 */
export function fmt(n: number): string {
  const s = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (n < 0 ? '-' : '') + s;
}

export function signed(n: number): string {
  if (n > 0) return '+' + fmt(n);
  if (n < 0) return '−' + fmt(-n);
  return '±0';
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error('missing #' + id);
  return el;
}

/** 按服务端时间计算剩余秒数，避免客户端时钟偏差。 */
export class ServerTime {
  private offset = 0;
  sync(serverNowIso: string): void {
    this.offset = Date.parse(serverNowIso) - Date.now();
  }
  now(): number {
    return Date.now() + this.offset;
  }
  secondsLeft(deadlineIso: string | null): number | null {
    if (!deadlineIso) return null;
    return Math.max(0, Math.ceil((Date.parse(deadlineIso) - this.now()) / 1000));
  }
}
