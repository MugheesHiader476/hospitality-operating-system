import { createLogger, format, transports } from 'winston'
import path from 'path'
import { app } from 'electron'
import fs from 'fs'

const logDir = path.join(app.getPath('userData'), 'Logs')
if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true, mode: 0o700 })

function redactSensitive(value: unknown) {
  return String(value ?? '')
    .replace(/(password|plainPassword|token|accessToken|refreshToken|authorization|cookie|apiKey|secret|privateKey)\s*[:=]\s*([^,\s}]+)/gi, '$1=[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1[REDACTED]')
}

export const logger = createLogger({
  level: ['error', 'warn', 'info', 'debug'].includes(process.env.LOG_LEVEL || '') ? process.env.LOG_LEVEL : 'info',
  format: format.combine(
    format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    // Only event labels. Native error metadata and stacks may contain private data.
    format.printf(({ timestamp, level, message }) =>
      `[${timestamp}] ${level.toUpperCase()}: ${redactSensitive(message).replace(/[\r\n]/g,' ')}`)
  ),
  transports: [
    new transports.File({
      filename: path.join(logDir, 'pos-error.log'),
      level: 'error',
      maxsize: 10 * 1024 * 1024,
      maxFiles: 5,
    }),
    new transports.File({
      filename: path.join(logDir, 'pos-combined.log'),
      maxsize: 10 * 1024 * 1024,
      maxFiles: 10, // Size-based rotation; business audit records remain in PostgreSQL.
    }),
  ],
})
