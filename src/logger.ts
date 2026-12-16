import pino from 'pino';

export const logOptions: pino.LoggerOptions = {
  level: process.env.LOG_LEVEL ?? 'info',
  // Transfer details can also occur in converter output and filesystem error messages.
  redact: { paths: ['key', 'url', 'filename', 'filePath', 'expected', 'got'], remove: true },
  serializers: {
    err(error: unknown) {
      if (!(error instanceof Error)) {
        return { type: 'Error' };
      }
      const code = (error as NodeJS.ErrnoException).code;
      return { type: error.name, code };
    },
  },
  formatters: {
    level(label) {
      return { level: label };
    },
  },
};

export const logger = pino(logOptions);
