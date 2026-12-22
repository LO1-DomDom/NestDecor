import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const idle = () => {};
export function traceJob(config) {
  const enabled =
    process.env.NESTDECOR_LOG === '1' ||
    (process.env.NESTDECOR_LOG == null &&
      process.env.NODE_ENV !== 'production' &&
      !process.env.NODE_TEST_CONTEXT);
  if (!enabled) return idle;
  const start = Date.now();
  const job = String(config.jobId || randomUUID())
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
  const folder = path.resolve('logs');
  const file = path.join(
    folder,
    'plan-' +
      new Date().toISOString().replace(/[:.]/g, '-') +
      '-' +
      job +
      '-' +
      randomUUID().slice(0, 8) +
      '.log',
  );
  const secrets = [config.serpKey, config.geminiKey].filter(Boolean);
  function clean(_, value) {
    if (typeof value !== 'string') return value;
    let s = value;
    for (const key of secrets)
      s = s
        .replaceAll(key, '[key]')
        .replaceAll(encodeURIComponent(key), '[key]');
    // Generated product IDs sometimes contain phone-like digit sequences.
    if (/^p_[0-9a-f]{18}$/.test(s)) return s;
    return s
      .replace(
        /(?:https?:\/\/|data:)[^\s]+|[\w.+-]+@[\w.-]+|[A-Za-z0-9_+/=-]{40,}|(?:\+84|0)(?:[ .-]?\d){9,10}(?!\d)/gi,
        '[hidden]',
      )
      .replace(/[\x00-\x1f]/g, ' ')
      .slice(0, 280);
  }
  let active = true;
  function disable(err) {
    console.warn('[NestDecor] Cannot write debug log:', err.code || err.name);
    active = false;
  }
  try {
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
    console.log('[NestDecor] Log:', file);
    // Retain only our own recent debug files. Never prune an ongoing job.
    for (const name of fs.readdirSync(folder)) {
      if (
        !/^plan-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[\w-]+-[a-f0-9]{8}\.log$/.test(
          name,
        )
      )
        continue;
      const old = path.join(folder, name);
      try {
        if (fs.lstatSync(old).mtimeMs < start - 7 * 86400000)
          fs.unlinkSync(old);
      } catch {}
    }
  } catch (err) {
    disable(err);
  }
  return (event, fields = {}) => {
    if (!active) return;
    try {
      const row = {
        time: new Date().toISOString(),
        ms: Date.now() - start,
        event,
        ...fields,
      };
      fs.appendFileSync(file, JSON.stringify(row, clean) + '\n');
    } catch (err) {
      disable(err);
    }
  };
}

// Never serialize a complete error, upstream request or response.
export function failure(e) {
  return {
    code: e.rejection || e.code || e.name,
    http: e.details?.status,
    cause: e.cause?.code,
    paths: e.issues?.map((i) => i.path.join('.') + ' ' + i.code),
    available: e.details?.availableGroups,
    minimumVnd: e.details?.minimumRequiredBudgetVnd,
    categories: e.details?.categories,
  };
}
