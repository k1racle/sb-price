// Отправка PDF менеджеру: email (SMTP), Telegram Bot API, MAX Bot API.
const nodemailer = require('nodemailer');
const { ProxyAgent, fetch: undiciFetch, FormData: UndiciFormData } = require('undici');
const { getSetting } = require('./db');

// Настройка берётся из админки (БД), fallback — переменная окружения.
function cfg(key, envName) {
  return getSetting(key) || (envName ? process.env[envName] : '') || '';
}

// список получателей через запятую/пробел
const list = (v) => String(v || '').split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);

// fetch с опциональным прокси (для Telegram с RU-серверов).
// Важно: используем fetch из npm-undici — глобальный fetch Node
// несовместим с npm-овским ProxyAgent для socks5 (UND_ERR_INVALID_ARG).
function proxiedFetch(url, options = {}, proxyUrl) {
  if (proxyUrl) options.dispatcher = new ProxyAgent(proxyUrl);
  return undiciFetch(url, options);
}

function tgProxy() {
  let p = cfg('telegram_proxy', 'TELEGRAM_PROXY');
  if (!p) return '';
  p = p.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(p)) {
    // формат магазинов прокси: host:port:login:pass -> login:pass@host:port
    const m = /^(\d+\.\d+\.\d+\.\d+):(\d+):([^:@\s]+):([^:@\s]+)$/.exec(p);
    if (m) p = `${m[3]}:${m[4]}@${m[1]}:${m[2]}`;
    p = 'http://' + p; // покрывает и login:pass@host:port, и host:port
  }
  return p;
}

async function sendEmail({ pdfBuffer, filename, subject, text }) {
  const host = cfg('smtp_host', 'SMTP_HOST');
  const user = cfg('smtp_user', 'SMTP_USER');
  const to = list(cfg('manager_email', 'MANAGER_EMAIL'));
  if (!host || !to.length) return { ok: false, error: 'SMTP/Email менеджера не настроены (админка → Цены и доставка)' };
  const transporter = nodemailer.createTransport({
    host,
    port: Number(cfg('smtp_port', 'SMTP_PORT')) || 465,
    secure: cfg('smtp_secure', 'SMTP_SECURE') !== 'false',
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: user ? { user, pass: cfg('smtp_pass', 'SMTP_PASS') } : undefined,
  });
  await transporter.sendMail({
    from: cfg('smtp_from', 'SMTP_FROM') || user,
    to,
    subject,
    text,
    attachments: [{ filename, content: pdfBuffer }],
  });
  return { ok: true };
}

async function sendTelegram({ pdfBuffer, filename, caption }) {
  const token = cfg('telegram_bot_token', 'TELEGRAM_BOT_TOKEN');
  const chatIds = list(cfg('telegram_chat_id', 'TELEGRAM_CHAT_ID'));
  if (!token || !chatIds.length) return { ok: false, error: 'Telegram бот/chat_id не настроены' };
  const failed = [];
  for (const chatId of chatIds) {
    // FormData из npm-undici: глобальный FormData Node несовместим
    // с npm-овским fetch — файл теряется ("no document in the request")
    const form = new UndiciFormData();
    form.append('chat_id', chatId);
    form.append('caption', caption.slice(0, 1024));
    form.append('document', new Blob([pdfBuffer], { type: 'application/pdf' }), filename);
    const res = await proxiedFetch(`https://api.telegram.org/bot${token}/sendDocument`, {
      method: 'POST',
      body: form,
    }, tgProxy());
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) failed.push(`${chatId}: ${data.description || 'HTTP ' + res.status}`);
  }
  return failed.length ? { ok: false, error: failed.join('; ') } : { ok: true };
}

const MAX_API = 'https://platform-api2.max.ru';

async function sendMax({ pdfBuffer, filename, caption }) {
  const token = cfg('max_bot_token', 'MAX_BOT_TOKEN');
  const chatIds = list(cfg('max_chat_id', 'MAX_CHAT_ID'));
  if (!token || !chatIds.length) return { ok: false, error: 'MAX бот/chat_id не настроены' };
  const auth = { Authorization: token };

  // 1. Получаем URL для загрузки файла
  const up = await fetch(`${MAX_API}/uploads?type=file`, { method: 'POST', headers: auth });
  const upData = await up.json().catch(() => ({}));
  if (!up.ok || !upData.url) return { ok: false, error: 'MAX uploads: ' + (upData.message || `HTTP ${up.status}`) };

  // 2. Загружаем файл (один раз на всех получателей)
  const form = new FormData();
  form.append('data', new Blob([pdfBuffer], { type: 'application/pdf' }), filename);
  const upRes = await fetch(upData.url, { method: 'POST', body: form });
  const upResData = await upRes.json().catch(() => ({}));
  const fileToken = upResData.token || (upResData.result && upResData.result.token);
  if (!upRes.ok || !fileToken) return { ok: false, error: 'MAX upload: ' + (upResData.message || `HTTP ${upRes.status}`) };

  // 3. Отправляем сообщение с вложением каждому получателю.
  // MAX обрабатывает файл асинхронно: пока не готов, API отвечает
  // errors.process.attachment.file.not.processed — повторяем с паузой.
  const failed = [];
  for (const chatId of chatIds) {
    const body = JSON.stringify({
      text: caption,
      attachments: [{ type: 'file', payload: { token: fileToken } }],
    });
    let lastErr = '';
    for (let attempt = 0; attempt < 6; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 1500));
      const msg = await fetch(`${MAX_API}/messages?chat_id=${encodeURIComponent(chatId)}`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body,
      });
      const msgData = await msg.json().catch(() => ({}));
      if (msg.ok) { lastErr = ''; break; }
      lastErr = msgData.message || `HTTP ${msg.status}`;
      if (!String(lastErr).includes('not.processed')) break;
    }
    if (lastErr) failed.push(`${chatId}: ${lastErr}`);
  }
  return failed.length ? { ok: false, error: 'MAX: ' + failed.join('; ') } : { ok: true };
}

// Тестовые текстовые сообщения (проверка настроек из админки)
async function sendTelegramText(text) {
  const token = cfg('telegram_bot_token', 'TELEGRAM_BOT_TOKEN');
  const chatIds = list(cfg('telegram_chat_id', 'TELEGRAM_CHAT_ID'));
  if (!token || !chatIds.length) return { ok: false, error: 'Telegram бот/chat_id не настроены' };
  const failed = [];
  for (const chatId of chatIds) {
    const r = await proxiedFetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    }, tgProxy());
    const d = await r.json().catch(() => ({}));
    if (!d.ok) failed.push(`${chatId}: ${d.description || 'HTTP ' + r.status}`);
  }
  return failed.length ? { ok: false, error: failed.join('; ') } : { ok: true };
}

async function sendMaxText(text) {
  const token = cfg('max_bot_token', 'MAX_BOT_TOKEN');
  const chatIds = list(cfg('max_chat_id', 'MAX_CHAT_ID'));
  if (!token || !chatIds.length) return { ok: false, error: 'MAX бот/chat_id не настроены' };
  const failed = [];
  for (const chatId of chatIds) {
    const r = await fetch(`${MAX_API}/messages?chat_id=${encodeURIComponent(chatId)}`, {
      method: 'POST',
      headers: { Authorization: token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) failed.push(`${chatId}: ${d.message || 'HTTP ' + r.status}`);
  }
  return failed.length ? { ok: false, error: failed.join('; ') } : { ok: true };
}

async function sendEmailText(subject, text) {
  const host = cfg('smtp_host', 'SMTP_HOST');
  const user = cfg('smtp_user', 'SMTP_USER');
  const to = list(cfg('manager_email', 'MANAGER_EMAIL'));
  if (!host || !to.length) return { ok: false, error: 'SMTP/Email менеджера не настроены' };
  const transporter = nodemailer.createTransport({
    host,
    port: Number(cfg('smtp_port', 'SMTP_PORT')) || 465,
    secure: cfg('smtp_secure', 'SMTP_SECURE') !== 'false',
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: user ? { user, pass: cfg('smtp_pass', 'SMTP_PASS') } : undefined,
  });
  await transporter.sendMail({ from: cfg('smtp_from', 'SMTP_FROM') || user, to, subject, text });
  return { ok: true };
}

// Шлёт во все настроенные каналы, возвращает результат по каждому.
async function sendToManager({ pdfBuffer, filename, caption, subject }) {
  const jobs = {
    email: () => sendEmail({ pdfBuffer, filename, subject, text: caption }),
    telegram: () => sendTelegram({ pdfBuffer, filename, caption }),
    max: () => sendMax({ pdfBuffer, filename, caption }),
  };
  const results = {};
  await Promise.all(
    Object.entries(jobs).map(async ([name, fn]) => {
      try {
        results[name] = await fn();
      } catch (e) {
        results[name] = { ok: false, error: String(e.message || e) };
      }
    })
  );
  return results;
}

module.exports = { sendToManager, sendEmail, sendTelegram, sendMax, sendTelegramText, sendMaxText, sendEmailText, proxiedFetch, tgProxy };
