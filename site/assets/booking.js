/* Client transport only. Validation and abuse protection must also exist in the Worker. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.XamBooking = api;
})(globalThis, function () {
  'use strict';
  const ENDPOINT = 'https://square-bar-d479xam-lead.daniil-mityashkin.workers.dev/';
  const MESSAGES = Object.freeze({
    input: 'Укажите имя и телефон.',
    invalid: 'Проверьте данные заявки и попробуйте ещё раз.',
    rate: 'Слишком много попыток. Подождите немного или позвоните нам.',
    server: 'Сервис записи временно недоступен. Попробуйте позже или позвоните нам.',
    network: 'Не удалось отправить заявку. Проверьте соединение или позвоните нам.',
    timeout: 'Не удалось дождаться подтверждения. Свяжитесь с нами по телефону, чтобы уточнить запись.',
    unconfirmed: 'Не удалось подтвердить приём заявки. Свяжитесь с нами по телефону.'
  });
  class BookingError extends Error {
    constructor(code) { super(code); this.name = 'BookingError'; this.code = code; }
  }
  const LIMITS = Object.freeze({ name: 80, phone: 32, car: 120 });
  const SERVICES = Object.freeze(['Тонировка', 'Фары', 'Реставрация кожи', 'Защита зон риска']);
  const invalidText = value => /[<>\u0000-\u001f\u007f]/u.test(value);
  function validate(input) {
    if (!input || typeof input !== 'object') return { ok: false, field: 'name', message: 'Укажите имя и телефон.' };
    const name = typeof input.name === 'string' ? input.name.normalize('NFC').trim().replace(/\s+/gu, ' ') : '';
    if (!name || input.name.length > LIMITS.name || invalidText(input.name)) {
      return { ok: false, field: 'name', message: 'Укажите имя без разметки, не более 80 символов.' };
    }
    const rawPhone = typeof input.phone === 'string' ? input.phone.trim() : '';
    if (!rawPhone || rawPhone.length > LIMITS.phone || !/^[+0-9\s().-]+$/u.test(rawPhone) ||
        (rawPhone.includes('+') && (!rawPhone.startsWith('+') || rawPhone.slice(1).includes('+')))) {
      return { ok: false, field: 'phone', message: 'Укажите номер с кодом страны, например +7 999 123-45-67.' };
    }
    let digits = rawPhone.replace(/\D/g, '');
    if (!rawPhone.startsWith('+')) {
      if (digits.length === 11 && digits.startsWith('8')) digits = '7' + digits.slice(1);
      else if (digits.length === 10 && /^[49]/.test(digits)) digits = '7' + digits;
      else if (!(digits.length === 11 && digits.startsWith('7'))) digits = '';
    }
    if (digits.length < 8 || digits.length > 15 || /^([0-9])\1+$/.test(digits) ||
        digits.startsWith('0') || (digits.startsWith('7') && digits.length !== 11)) {
      return { ok: false, field: 'phone', message: 'Проверьте номер телефона и код страны.' };
    }
    const car = typeof input.car === 'string' ? input.car.normalize('NFC').trim() : '';
    if (typeof input.car !== 'string' || input.car.length > LIMITS.car || invalidText(input.car)) {
      return { ok: false, field: 'car', message: 'Укажите автомобиль без разметки, не более 120 символов.' };
    }
    if (!SERVICES.includes(input.service)) return { ok: false, field: 'service', message: 'Выберите услугу из списка.' };
    return { ok: true, values: { name, phone: '+' + digits, car, service: input.service } };
  }
  async function send(payload, options = {}) {
    const checked = validate(payload);
    if (!checked.ok) throw new BookingError('invalid');
    const controller = new AbortController();
    const timeoutMs = options.timeoutMs ?? 15000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await (options.fetchImpl || globalThis.fetch)(ENDPOINT, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(checked.values), signal: controller.signal, credentials: 'omit'
      });
      if (!response.ok) {
        throw new BookingError(response.status === 429 ? 'rate' :
          response.status === 400 || response.status === 422 ? 'invalid' : 'server');
      }
      let result;
      try { result = await response.json(); }
      catch (error) {
        if (controller.signal.aborted) throw new BookingError('timeout');
        throw new BookingError('unconfirmed');
      }
      if (!result || typeof result !== 'object' || Array.isArray(result) ||
          !(result.ok === true || result.success === true) ||
          result.ok === false || result.success === false) {
        throw new BookingError('unconfirmed');
      }
      return result;
    } catch (error) {
      if (error instanceof BookingError) throw error;
      throw new BookingError(controller.signal.aborted ? 'timeout' : 'network');
    } finally { clearTimeout(timer); }
  }
  return Object.freeze({ send, validate, limits: LIMITS, message: error => MESSAGES[error?.code] || MESSAGES.network });
});
