import { ticketService } from './record-kind.js';
import { escape as e } from './html.js';
import { compareRecentDepartures, dateLabel } from './journey-date.js';

export function showRelatedTickets(container, title, records, trigger, { onClose, edit = false, onEdit, position, emptyText } = {}) {
  const tickets = [...new Map(records.map(record => [record.id, record])).values()];
  if ((!tickets.length && !emptyText) || container.querySelector('.related-tickets-dialog[open]')) return;
  const dialog = container.ownerDocument.createElement('dialog');
  dialog.className = 'modal related-tickets-dialog';
  dialog.setAttribute('aria-labelledby', 'related-tickets-title');
  tickets.sort(compareRecentDepartures);
  dialog.innerHTML = `<div class="modal-heading">
    <div><h2 id="related-tickets-title">${e(title)}</h2><p>${tickets.length} 张相关票据</p></div>
    <button class="button secondary small" type="button" data-close-related autofocus>关闭</button>
  </div>${tickets.length ? `<ul class="related-tickets-list">${tickets.map(record => `<li><button type="button" data-action="${edit ? 'edit' : 'view'}" data-id="${e(record.id)}">
      <span class="related-ticket-meta"><strong>${e(ticketService(record) || (record.type === 'rail' ? '火车票' : '机票'))}</strong>
        <span>${e(dateLabel(record.departureDate))}</span></span>
      <span class="related-ticket-route">${e(record.origin || record.originCode || '出发地')} → ${e(record.destination || record.destinationCode || '到达地')}</span>
    </button></li>`).join('')}</ul>` : `<p class="detail-body">${e(emptyText)}</p>`}`;
  const buttons = [...dialog.querySelectorAll('.related-tickets-list button')];
  dialog.addEventListener('click', event => {
    const ticket = event.target.closest('.related-tickets-list button');
    if (edit && ticket && !ticket.disabled) {
      const selected = { id: ticket.dataset.id, index: buttons.indexOf(ticket), scrollTop: dialog.scrollTop };
      dialog.close();
      if (onEdit) { event.stopPropagation(); onEdit(selected); }
    } else if (event.target === dialog || event.target.closest('[data-close-related]')) dialog.close();
    else ticket?.focus({ preventScroll: true });
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    dialog.close();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    onClose?.();
    trigger?.focus({ preventScroll: true });
  }, { once: true });
  container.append(dialog);
  dialog.showModal();
  if (position) {
    dialog.scrollTop = position.scrollTop;
    const target = buttons.find(button => button.dataset.id === position.id) || buttons[Math.min(position.index, buttons.length - 1)];
    (target || dialog.querySelector('[data-close-related]')).focus();
  }
}
