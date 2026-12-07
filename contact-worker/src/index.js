const MAX_BODY_BYTES = 16_384;
const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const CONTACT_TO = 'request@natalliagenova.com';
const CONTACT_FROM = 'website@natalliagenova.com';

const labels = {
  worldRegion: 'Целевой регион', country: 'Конкретная страна', clinicType: 'Тип клиники',
  branches: 'Филиалы', staff: 'Сотрудники', russiaRegions: 'Регионы России',
  otherRegion: 'Другой регион', english: 'Английский язык', languages: 'Другие языки',
  department: 'Международный департамент', departmentAge: 'Срок работы департамента',
  budget: 'Бюджет', timeline: 'Ожидаемый срок', patients: 'Иностранные пациенты сейчас',
  company: 'Организация', contact: 'Имя', position: 'Должность', email: 'Email',
  phone: 'Телефон', website: 'Сайт', comment: 'Комментарий',
};
const limits = { company: 160, contact: 100, email: 254, comment: 2000, website: 300, phone: 80 };
const choices = {
  clinicType: ['Профильная клиника', 'Многопрофильная клиника', 'Медицинский центр'],
  branches: ['1', '2–5', '6–9', '10 и более'],
  staff: ['До 10', '10–49', '50–299', '300 и более'],
  english: ['Да', 'Нет'], department: ['Да', 'Нет'], budget: ['Да', 'Нет'],
  timeline: ['Через месяц', 'Через 6 месяцев', 'Через год и более'],
  patients: ['Да', 'Нет'],
  departmentAge: ['Менее 6 месяцев', '6–12 месяцев', '1–3 года', 'Более 3 лет'],
};

function json(status, code, extra = {}) {
  return Response.json({ status: code, ...extra }, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

async function readLimitedJson(request) {
  const length = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) throw new Error('too_large');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('invalid_body');
  let size = 0;
  const chunks = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new Error('too_large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new Error('invalid_body'); }
}

function cleanFields(type, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const fields = {};
  const keys = type === 'clinic' ? Object.keys(labels) : ['partnerType', 'partnerCompany', 'partnerEmail', 'partnerComment'];
  for (const key of keys) {
    const value = raw[key];
    if (value == null || value === '') continue;
    if (typeof value !== 'string') return null;
    const cleaned = value.trim();
    if (cleaned.length > (limits[key] ?? (key.includes('Comment') ? 2000 : 120)) || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(cleaned)) return null;
    if (cleaned) fields[key] = cleaned;
  }
  const email = type === 'clinic' ? fields.email : fields.partnerEmail;
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  if (type === 'clinic') {
    if (!fields.company || !fields.contact || !fields.worldRegion || !fields.clinicType ||
      !fields.branches || !fields.staff || !fields.english || !fields.department ||
      !fields.budget || !fields.timeline || !fields.patients) return null;
    if (fields.department === 'Да' && !fields.departmentAge) return null;
    for (const [key, allowed] of Object.entries(choices)) {
      if (fields[key] && !allowed.includes(fields[key])) return null;
    }
  } else if (!fields.partnerCompany || !fields.partnerType ||
    !['Агентство медицинского туризма', 'VIP-туристическое агентство', 'Премиальный отель', 'Консьерж-сервис', 'Другое'].includes(fields.partnerType)) return null;
  return fields;
}

function emailText(type, fields) {
  const names = type === 'clinic' ? labels : {
    partnerType: 'Тип организации', partnerCompany: 'Организация',
    partnerEmail: 'Email', partnerComment: 'Запрос',
  };
  return [type === 'clinic' ? 'Заявка на оценку международного направления' : 'Запрос на партнёрство',
    '', ...Object.entries(fields).map(([key, value]) => `${names[key]}: ${value}`)].join('\n');
}

export async function handleContact(request, env) {
  if (new URL(request.url).pathname !== '/api/contact') return json(404, 'not_found');
  if (request.method !== 'POST') return json(405, 'method_not_allowed');
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) return json(415, 'unsupported_media_type');
  const origin = request.headers.get('Origin');
  if (!origin || origin !== new URL(request.url).origin) return json(403, 'forbidden_origin');
  if (!env.TURNSTILE_SECRET_KEY || !env.EMAIL?.send) {
    return json(503, 'not_configured');
  }

  let body;
  try { body = await readLimitedJson(request); }
  catch (error) { return json(error.message === 'too_large' ? 413 : 400, error.message === 'too_large' ? 'too_large' : 'invalid_body'); }
  if (!body || typeof body !== 'object' || Array.isArray(body) || !['clinic', 'partner'].includes(body.type)) return json(400, 'invalid_body');
  if (body.companyFax) return json(400, 'invalid_body'); // Hidden honeypot field.
  if (body.consent !== true) return json(400, 'consent_required');
  const fields = cleanFields(body.type, body.fields);
  if (!fields) return json(400, 'invalid_fields');
  if (typeof body.turnstileToken !== 'string' || !body.turnstileToken || body.turnstileToken.length > 2048) return json(400, 'turnstile_required');

  let verified;
  try {
    const response = await fetch(VERIFY_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: body.turnstileToken,
        remoteip: request.headers.get('CF-Connecting-IP') || undefined }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return json(502, 'verification_unavailable');
    verified = await response.json();
  } catch { return json(502, 'verification_unavailable'); }
  const expectedAction = body.type === 'clinic' ? 'clinic-contact' : 'partner-contact';
  if (!verified.success || verified.hostname !== new URL(request.url).hostname || verified.action !== expectedAction) {
    return json(400, 'turnstile_failed');
  }

  let sent;
  try {
    sent = await env.EMAIL.send({
      from: CONTACT_FROM, to: CONTACT_TO, replyTo: body.type === 'clinic' ? fields.email : fields.partnerEmail,
      subject: body.type === 'clinic' ? 'Заявка с сайта: развитие клиники' : 'Запрос с сайта: партнёрство',
      text: emailText(body.type, fields),
    });
  } catch { return json(502, 'email_unavailable'); }
  if (!sent?.messageId) return json(502, 'email_unavailable');

  // Accepted by Email Sending is not proof of mailbox delivery.
  return json(202, 'accepted', { reference: sent.messageId });
}

export default { fetch: handleContact };
