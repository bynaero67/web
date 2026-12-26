function redactSecrets(input) {
  const str = typeof input === 'string' ? input : String(input ?? '');
  const token = (process.env.DISCORD_TOKEN || '').trim();
  let safe = str;
  if (token && token.length > 8) {
    safe = safe.split(token).join('[REDACTED_TOKEN]');
  }
  // Redact Discord token-shaped patterns (base64.6chars.27+chars)
  safe = safe.replace(/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{20,}/g, '[REDACTED_TOKEN]');
  return safe;
}

function formatLine(level, scope, message, meta) {
  const ts = new Date().toISOString();
  const base = `[${ts}] [${level}] [${scope}] ${redactSecrets(message)}`;
  if (!meta) return base;
  try {
    return `${base} ${redactSecrets(JSON.stringify(meta))}`;
  } catch {
    return base;
  }
}

module.exports = {
  info(scope, message, meta) {
    console.log(formatLine('INFO', scope, message, meta));
  },
  warn(scope, message, meta) {
    console.warn(formatLine('WARN', scope, message, meta));
  },
  error(scope, message, err) {
    const details = err instanceof Error ? err.stack || err.message : err;
    console.error(formatLine('ERROR', scope, message, details));
  },
};
