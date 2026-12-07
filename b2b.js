const form = document.querySelector('#assessmentForm');
const partnerForm = document.querySelector('#partnerForm');
const $ = selector => document.querySelector(selector);
const SITE_KEY = '0x4AAAAAAGkvAFkU5OhU0Vxk'; // Public Turnstile site key.
let clinicWidget;
let partnerWidget;

const labels = {
  worldRegion: 'Целевой регион', country: 'Конкретная страна', clinicType: 'Тип клиники',
  branches: 'Филиалы', staff: 'Сотрудники', russiaRegions: 'Регионы России',
  otherRegion: 'Другой регион', english: 'Английский язык', languages: 'Другие языки',
  department: 'Международный департамент', departmentAge: 'Срок работы департамента',
  budget: 'Бюджет', timeline: 'Ожидаемый срок', patients: 'Иностранные пациенты сейчас',
  company: 'Организация', contact: 'Имя', position: 'Должность', email: 'Email',
  phone: 'Телефон', website: 'Сайт', comment: 'Комментарий',
};

function showStatus(element, message, isError = true) {
  element.textContent = message;
  element.hidden = false;
  element.classList.toggle('error', isError);
}

function renderPartnerWidget() {
  if (!window.turnstile || partnerWidget !== undefined) return;
  partnerWidget = turnstile.render('#partner-turnstile', {
    sitekey: SITE_KEY, action: 'partner-contact', theme: 'light', size: innerWidth < 430 ? 'compact' : 'flexible',
    'error-callback': () => showStatus($('#partnerStatus'), 'Не удалось загрузить проверку. Обновите страницу и попробуйте ещё раз.'),
  });
}

window.onTurnstileReady = () => {
  clinicWidget = turnstile.render('#clinic-turnstile', {
    sitekey: SITE_KEY, action: 'clinic-contact', theme: 'light', size: innerWidth < 430 ? 'compact' : 'flexible',
    'error-callback': () => showStatus($('#formError'), 'Не удалось загрузить проверку. Обновите страницу и попробуйте ещё раз.'),
  });
  if ($('#partnerDialog').open) renderPartnerWidget();
};

const messages = {
  not_configured: 'Отправка пока не настроена. Напишите нам в WhatsApp.',
  turnstile_required: 'Дождитесь завершения проверки и попробуйте ещё раз.',
  turnstile_failed: 'Проверка не пройдена или устарела. Попробуйте ещё раз.',
  verification_unavailable: 'Проверка временно недоступна. Попробуйте позже.',
  email_unavailable: 'Почтовый сервис не принял запрос. Попробуйте позже или напишите в WhatsApp.',
  invalid_fields: 'Проверьте заполненные поля и попробуйте ещё раз.',
  consent_required: 'Подтвердите согласие на обработку контактных данных.',
};

async function send(type, fields, consent, companyFax, widgetId, status, button) {
  const token = window.turnstile && widgetId !== undefined ? turnstile.getResponse(widgetId) : '';
  if (!token) {
    showStatus(status, 'Дождитесь завершения проверки и попробуйте ещё раз.');
    return false;
  }
  status.hidden = true;
  button.disabled = true;
  const oldText = button.textContent;
  button.textContent = 'Отправляем…';
  try {
    const response = await fetch('/api/contact', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, fields, consent, companyFax, turnstileToken: token }),
    });
    const result = await response.json();
    if (response.status !== 202 || result.status !== 'accepted') {
      showStatus(status, messages[result.status] || 'Не удалось отправить запрос. Попробуйте позже.');
      return false;
    }
    return true;
  } catch {
    showStatus(status, 'Нет связи с сервером. Попробуйте позже или напишите в WhatsApp.');
    return false;
  } finally {
    if (window.turnstile && widgetId !== undefined) turnstile.reset(widgetId);
    button.disabled = false;
    button.textContent = oldText;
  }
}

form.addEventListener('change', event => {
  if (event.target.name === 'department') {
    const yes = event.target.value === 'Да';
    $('#departmentDetails').hidden = !yes;
    $('#departmentAge').disabled = !yes;
    $('#departmentAge').required = yes;
    if (!yes) $('#departmentAge').value = '';
  }
  $('#formError').hidden = true;
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const invalid = [...form.elements].find(element => !element.disabled && element.willValidate && !element.checkValidity());
  if (invalid) {
    showStatus($('#formError'), 'Пожалуйста, заполните обязательные поля и проверьте формат данных.');
    invalid.focus();
    invalid.reportValidity();
    return;
  }
  const fields = Object.fromEntries(new FormData(form));
  delete fields.companyFax;
  const accepted = await send('clinic', fields, $('#consent').checked, $('#companyFax').value,
    clinicWidget, $('#formError'), $('#submit'));
  if (!accepted) return;
  const result = $('#result');
  result.replaceChildren();
  for (const [key, value] of Object.entries(fields)) {
    if (!value || !labels[key]) continue;
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = labels[key];
    dd.textContent = value;
    result.append(dt, dd);
  }
  form.hidden = true;
  $('#success').hidden = false;
  $('.form-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

$('#edit').addEventListener('click', () => {
  form.reset();
  $('#departmentDetails').hidden = true;
  $('#departmentAge').disabled = true;
  $('#departmentAge').required = false;
  $('#formError').hidden = true;
  $('#success').hidden = true;
  form.hidden = false;
  $('.form-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

$('#partnerLink').addEventListener('click', () => {
  partnerForm.reset();
  $('#partnerSubmit').disabled = false;
  $('#partnerStatus').hidden = true;
  $('#partnerDialog').showModal();
  renderPartnerWidget();
});
$('#closePartner').addEventListener('click', () => $('#partnerDialog').close());
partnerForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!partnerForm.reportValidity()) return;
  const fields = {
    partnerType: $('#partnerType').value,
    partnerCompany: $('#partnerCompany').value,
    partnerEmail: $('#partnerEmail').value,
    partnerComment: $('#partnerComment').value,
  };
  const accepted = await send('partner', fields, $('#partnerConsent').checked, $('#partnerFax').value,
    partnerWidget, $('#partnerStatus'), $('#partnerSubmit'));
  if (!accepted) return;
  showStatus($('#partnerStatus'), 'Почтовый сервис принял запрос. Это не подтверждение доставки письма в почтовый ящик.', false);
  $('#partnerSubmit').disabled = true;
});
