let timer: number | undefined;
/** 页面顶部的短暂提示。 */
export function toast(msg: string, isErr = false, ms = 2600): void {
  let t = document.getElementById('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.className = 'toast show' + (isErr ? ' err' : '');
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    t!.className = 'toast';
  }, ms);
}
