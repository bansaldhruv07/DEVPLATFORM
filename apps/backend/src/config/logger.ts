import winston from 'winston';

const { combine, timestamp, printf, colorize, errors, json } = winston.format;

const readable = printf(({ level, message, timestamp, stack, ...meta }) => {
  const extra = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
  return `${timestamp} [${level}]: ${message}${extra}${stack ? `\n${stack}` : ''}`;
});

const isProduction = process.env.NODE_ENV === 'production';

// Logs go to stdout only. Hosting platforms collect stdout, and their disks are
// ephemeral, so rotating log files there would be lost on every deploy.
const logger = winston.createLogger({
  level: isProduction ? 'info' : 'debug',
  silent: process.env.NODE_ENV === 'test',
  transports: [
    new winston.transports.Console({
      format: isProduction
        ? combine(timestamp(), errors({ stack: true }), json())
        : combine(colorize(), timestamp({ format: 'HH:mm:ss' }), errors({ stack: true }), readable),
    }),
  ],
});

export default logger;
