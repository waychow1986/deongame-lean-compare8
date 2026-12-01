import { esc } from './format';

let seq = 0;

export interface DialogButton {
  label: string;
  cls?: string;
  value: string;
}

/** 模态确认框（role=dialog，aria-labelledby 指向标题）；返回所点按钮的 value，按 Esc 时返回 'cancel'。 */
export function openDialog(title: string, bodyHtml: string, buttons: DialogButton[], opts: { id?: string; closable?: boolean } = {}): {
  result: Promise<string>;
  el: HTMLElement;
  close: () => void;
} {
  const id = 'dlg-' + ++seq;
  const mask = document.createElement('div');
  mask.className = 'mask show';
  if (opts.id) mask.id = opts.id;
  mask.innerHTML =
    `<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="${id}-t">` +
    `<h2 id="${id}-t">${esc(title)}</h2><div class="dlg-body">${bodyHtml}</div>` +
    `<div class="actions">${buttons.map((b, i) => `<button type="button" class="btn ${b.cls ?? ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
  document.body.appendChild(mask);
  let resolveFn!: (v: string) => void;
  const result = new Promise<string>((r) => (resolveFn = r));
  const close = (v = 'cancel') => {
    if (!mask.isConnected) return;
    mask.remove();
    document.removeEventListener('keydown', onKey);
    resolveFn(v);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && opts.closable !== false) close('cancel');
  };
  document.addEventListener('keydown', onKey);
  mask.querySelectorAll<HTMLButtonElement>('.actions button').forEach((btn) => {
    btn.addEventListener('click', () => close(buttons[Number(btn.dataset.i)].value));
  });
  const last = mask.querySelector<HTMLButtonElement>('.actions button:last-child');
  last?.focus();
  return { result, el: mask, close: () => close('cancel') };
}

export async function confirmDialog(title: string, bodyHtml: string, okLabel = '确定', cancelLabel = '取消', okCls = 'primary'): Promise<boolean> {
  const d = openDialog(title, bodyHtml, [
    { label: cancelLabel, value: 'cancel' },
    { label: okLabel, value: 'ok', cls: okCls },
  ]);
  return (await d.result) === 'ok';
}
