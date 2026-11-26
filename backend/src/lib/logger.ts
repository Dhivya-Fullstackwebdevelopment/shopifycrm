type Level = 'debug' | 'info' | 'warn' | 'error';
const emit = (level: Level, msg: string, meta?: Record<string, unknown>) => {
  if (process.env.NODE_ENV === 'test' && level !== 'error') return;
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...meta });
  (level === 'error' ? console.error : console.log)(line);
};
export const logger = {
  debug: (m: string, x?: Record<string, unknown>) => emit('debug', m, x),
  info: (m: string, x?: Record<string, unknown>) => emit('info', m, x),
  warn: (m: string, x?: Record<string, unknown>) => emit('warn', m, x),
  error: (m: string, x?: Record<string, unknown>) => emit('error', m, x),
};
