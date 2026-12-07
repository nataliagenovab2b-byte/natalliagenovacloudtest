import test from 'node:test';
import assert from 'node:assert/strict';
import { handleContact } from '../contact-worker/src/index.js';

const url = 'https://natalliagenova.com/api/contact';
const sent = [];
const env = { TURNSTILE_SECRET_KEY: 'test-secret', EMAIL: {
  async send(message) { sent.push(message); return { messageId: 'test-message-id' }; },
} };
const fields = {
  worldRegion: 'Европа', clinicType: 'Медицинский центр', branches: '1', staff: 'До 10',
  english: 'Да', department: 'Нет', budget: 'Да', timeline: 'Через год и более',
  patients: 'Нет', company: 'Тестовая клиника', contact: 'Тест', email: 'test@example.com',
  russiaRegions: 'Москва',
};
const body = { type: 'clinic', fields, consent: true, companyFax: '', turnstileToken: 'test-token' };
const request = (value = body, options = {}) => new Request(url, {
  method: options.method || 'POST',
  headers: { Origin: options.origin ?? 'https://natalliagenova.com', 'Content-Type': 'application/json' },
  ...(options.method === 'GET' ? {} : { body: JSON.stringify(value) }),
});
const result = async (value, options) => {
  const response = await handleContact(request(value, options), env);
  return { code: response.status, body: await response.json() };
};

test('rejects wrong methods, origins, spam, invalid fields and missing tokens before external calls', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('Unexpected external call'); };
  try {
    assert.equal((await result(body, { method: 'GET' })).code, 405);
    assert.equal((await result(body, { origin: 'https://evil.example' })).code, 403);
    assert.equal((await result({ ...body, companyFax: 'spam' })).code, 400);
    assert.equal((await result({ ...body, consent: false })).code, 400);
    assert.equal((await result({ ...body, fields: { ...fields, email: 'invalid' } })).code, 400);
    assert.equal((await result({ ...body, turnstileToken: '' })).code, 400);
  } finally { globalThis.fetch = previous; }
});

test('requires valid Turnstile hostname and action before sending email', async () => {
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ success: true, hostname: 'other.example', action: 'clinic-contact' });
  };
  try {
    const response = await result(body);
    assert.equal(response.code, 400);
    assert.equal(response.body.status, 'turnstile_failed');
    assert.equal(calls, 1);
  } finally { globalThis.fetch = previous; }
});

test('returns accepted only after Siteverify and Email Sending accept the clinic request', async () => {
  const previous = globalThis.fetch;
  sent.length = 0;
  const calls = [];
  globalThis.fetch = async (endpoint, options) => {
    calls.push({ endpoint, options });
    return Response.json({ success: true, hostname: 'natalliagenova.com', action: 'clinic-contact' });
  };
  try {
    const response = await result(body);
    assert.equal(response.code, 202);
    assert.equal(response.body.status, 'accepted');
    assert.equal(calls.length, 1);
    assert.equal(JSON.parse(calls[0].options.body).secret, env.TURNSTILE_SECRET_KEY);
    const email = sent[0];
    assert.equal(email.to, 'request@natalliagenova.com');
    assert.equal(email.from, 'website@natalliagenova.com');
    assert.match(email.text, /Тестовая клиника/);
    assert.equal(email.text.includes(env.TURNSTILE_SECRET_KEY), false);
  } finally { globalThis.fetch = previous; }
});

test('does not claim acceptance when Email Sending fails', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ success: true, hostname: 'natalliagenova.com', action: 'partner-contact' });
  const oldSend = env.EMAIL.send;
  env.EMAIL.send = async () => { throw new Error('Email rejected'); };
  try {
    const partner = { type: 'partner', fields: {
      partnerType: 'Премиальный отель', partnerCompany: 'Отель', partnerEmail: 'test@example.com',
    }, consent: true, companyFax: '', turnstileToken: 'test-token' };
    const response = await result(partner);
    assert.equal(response.code, 502);
    assert.equal(response.body.status, 'email_unavailable');
  } finally { globalThis.fetch = previous; env.EMAIL.send = oldSend; }
});
