/* Lightweight contact helper — inquiry form delivery, email fallback and copy helpers.
   Nothing the visitor types is written to browser storage or logged. */
(() => {
  'use strict';
  const form = document.getElementById('workflow-inquiry');
  if (!form) return;
  const task = document.getElementById('inquiry-task');
  const source = document.getElementById('inquiry-source');
  const email = form.elements.email;
  const context = form.querySelector('.inquiry-context');
  const submit = form.querySelector('[type="submit"]');
  const cases = form.querySelectorAll('[data-case]');
  const states = form.querySelectorAll('[data-state]');
  const mailLink = document.getElementById('mail-inquiry-link');
  const copyEmailButton = document.getElementById('copy-inquiry-email');
  const copyTextButton = document.getElementById('copy-inquiry-text');
  const copyStatus = document.getElementById('copy-email-status');

  const messages = {
    ko: {
      email: '이메일 주소를 복사했어요.',
      text: '문의 내용을 복사했어요. 메일이나 메신저에 붙여넣어 보내주세요.',
      empty: '복사할 문의 내용을 먼저 적어주세요.',
      failure: '자동 복사가 안 됐어요. 직접 선택해서 복사해 주세요.'
    },
    en: {
      email: 'Email address copied.',
      text: 'Your message was copied. Paste it into an email or chat to send it.',
      empty: 'Write your message first, then copy it.',
      failure: 'Copy failed. Please select the text and copy it yourself.'
    },
    ja: {
      email: 'メールアドレスをコピーしました。',
      text: '問い合わせ内容をコピーしました。メールやチャットに貼り付けて送ってください。',
      empty: '先に問い合わせ内容を入力してください。',
      failure: 'コピーできませんでした。直接選択してコピーしてください。'
    }
  };
  const copyState = { result: '' };
  function lang() {
    return Object.prototype.hasOwnProperty.call(messages, document.documentElement.lang)
      ? document.documentElement.lang : 'ko';
  }
  function renderCopyStatus() {
    if (!copyStatus) return;
    copyStatus.textContent = copyState.result ? messages[lang()][copyState.result] : '';
    copyStatus.dataset.copyResult = copyState.result;
  }

  // Legacy fallback is only attempted if the secure Clipboard API is unavailable
  // or rejects (for example due to browser permissions).
  function copyLegacy(value) {
    const field = document.createElement('textarea');
    field.value = value;
    field.setAttribute('readonly', '');
    field.setAttribute('aria-hidden', 'true');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    field.style.pointerEvents = 'none';
    document.body.appendChild(field);
    field.focus();
    field.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } finally {
      field.remove();
    }
    return copied;
  }
  async function copy(value) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
          await navigator.clipboard.writeText(value);
          return true;
        } catch (error) {
          return copyLegacy(value);
        }
      }
      return copyLegacy(value);
    } catch (error) {
      return false;
    }
  }

  // The visitor's own words plus the case they came from and their reply address,
  // as plain text for the email fallback and the copy button.
  function inquiryText() {
    const message = task.value.trim();
    if (!message) return '';
    const lines = [message, ''];
    const selected = form.querySelector('[data-case]:not([hidden])');
    if (selected && !context.hidden) {
      const heading = context.querySelector('[data-i18n="inquiry-case"]');
      lines.push((heading ? heading.textContent.trim() + ': ' : '') + selected.textContent.trim());
    }
    const reply = email.value.trim();
    if (reply) {
      const label = form.querySelector('label[for="inquiry-email"]');
      lines.push((label ? label.textContent.trim() + ': ' : '') + reply);
    }
    return lines.join('\n').trim();
  }

  if (copyEmailButton && mailLink) {
    copyEmailButton.addEventListener('click', async () => {
      copyEmailButton.disabled = true;
      const copied = await copy(mailLink.textContent.trim());
      copyEmailButton.disabled = false;
      copyState.result = copied ? 'email' : 'failure';
      renderCopyStatus();
    });
  }
  if (copyTextButton) {
    copyTextButton.addEventListener('click', async () => {
      const text = inquiryText();
      if (!text) {
        copyState.result = 'empty';
        renderCopyStatus();
        task.focus({ preventScroll: true });
        return;
      }
      copyTextButton.disabled = true;
      const copied = await copy(text);
      copyTextButton.disabled = false;
      copyState.result = copied ? 'text' : 'failure';
      renderCopyStatus();
    });
  }
  if (mailLink) {
    // Fill the email draft with what the visitor already typed, at the moment they
    // choose email. Built on click so it always reflects the current text and language.
    mailLink.addEventListener('click', () => {
      const base = mailLink.getAttribute('href').replace(/[?&]body=[^&]*/, '');
      const text = inquiryText();
      mailLink.setAttribute('href', text
        ? base + (base.includes('?') ? '&' : '?') + 'body=' + encodeURIComponent(text.slice(0, 1500))
        : base);
    });
  }
  new MutationObserver(renderCopyStatus).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang']
  });

  function showState(name) {
    states.forEach(el => { el.hidden = el.dataset.state !== name; });
  }
  function selectCase(name) {
    source.value = name;
    source.disabled = !name;
    context.hidden = !name;
    cases.forEach(el => { el.hidden = el.dataset.case !== name; });
  }

  // Return from a plain (no-AJAX) POST through FormSubmit's _next redirect.
  // The marker is removed from the address so a reload or a shared link does not repeat it.
  const params = new URLSearchParams(location.search);
  if (params.get('inquiry') === 'sent') {
    showState('done');
    params.delete('inquiry');
    const query = params.toString();
    try {
      history.replaceState(null, '', location.pathname + (query ? '?' + query : '') + location.hash);
    } catch (error) { /* address stays as is */ }
  }

  document.querySelectorAll('a[href="#contact"]').forEach(link => {
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      selectCase(link.dataset.inquiryCase || '');
      task.focus({ preventScroll: true });
    });
  });

  // After one unconfirmed AJAX attempt the visitor's next press of the button goes out
  // as a plain form POST, a delivery path that does not depend on fetch or JSON.
  // Nothing is ever re-sent automatically: a timed-out request may already have arrived.
  let ajaxUnconfirmed = false;
  form.addEventListener('input', () => showState(''));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    if (!task.value.trim()) {
      task.value = '';
      task.reportValidity();
      return;
    }
    if (ajaxUnconfirmed) {
      submit.disabled = true;
      showState('pending');
      HTMLFormElement.prototype.submit.call(form);
      return;
    }
    const payload = new FormData(form);
    payload.delete('_next');
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20000);
    submit.disabled = true;
    task.readOnly = email.readOnly = true;
    showState('pending');
    try {
      const endpoint = new URL(form.action);
      endpoint.pathname = '/ajax' + endpoint.pathname;
      const response = await fetch(endpoint.href, {
        method: 'POST', headers: { Accept: 'application/json' }, body: payload, signal: controller.signal
      });
      const result = await response.json();
      if (!response.ok || String(result.success) !== 'true' || /activat|confirm your email/i.test(result.message || '')) {
        throw new Error('Delivery unconfirmed');
      }
      form.reset();
      selectCase('');
      showState('done');
    } catch {
      ajaxUnconfirmed = true;
      showState('error');
    } finally {
      clearTimeout(timeout);
      task.readOnly = email.readOnly = false;
      submit.disabled = false;
    }
  });
  // A page restored from the back/forward cache after the plain POST must be usable again.
  window.addEventListener('pageshow', () => { submit.disabled = false; });
})();
