import { createEl } from '../core/sanitize';

export type ToastType = 'info' | 'success' | 'warning' | 'error';

export function showToast(message: string, type: ToastType = 'info'): void {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const colors: Record<ToastType, string> = {
    success: 'bg-emerald-800 text-white border-emerald-600',
    error: 'bg-red-700 text-white border-red-500',
    warning: 'bg-amber-600 text-white border-amber-400',
    info: 'bg-slate-900 text-white border-slate-700'
  };

  const toast = createEl(
    'div',
    `pointer-events-auto rounded-2xl border px-4 py-3 shadow-xl text-xs sm:text-sm font-medium transition-all duration-300 ${colors[type]}`,
    message
  );
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-6px)';
    setTimeout(() => toast.remove(), 250);
  }, 3800);
}

export interface ModalButton {
  text: string;
  className?: string;
  closeAfter?: boolean;
  onClick?: () => void | Promise<void>;
}

export function openModal(options: {
  title: string;
  buildBody: (bodyEl: HTMLElement) => void;
  buttons?: ModalButton[];
}): void {
  const modal = document.getElementById('app-modal');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  const footerEl = document.getElementById('modal-footer');
  if (!modal || !titleEl || !bodyEl || !footerEl) return;

  titleEl.textContent = options.title;
  bodyEl.innerHTML = '';
  options.buildBody(bodyEl);

  footerEl.innerHTML = '';
  for (const btn of options.buttons ?? [{ text: 'Đóng' }]) {
    const el = createEl(
      'button',
      btn.className ?? 'px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white',
      btn.text
    );
    el.type = 'button';
    el.onclick = async () => {
      if (btn.onClick) await btn.onClick();
      if (btn.closeAfter !== false) closeModal();
    };
    footerEl.appendChild(el);
  }

  modal.classList.remove('hidden');
}

export function closeModal(): void {
  document.getElementById('app-modal')?.classList.add('hidden');
}

export function downloadTextFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
