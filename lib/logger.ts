import { prisma } from "./prisma";

export enum LogLevel {
  INFO = "info",
  WARN = "warn",
  ERROR = "error",
  SUCCESS = "success",
}

export interface LogEntry {
  level: LogLevel;
  message: string;
  platform?: string;
  metadata?: Record<string, any>;
}

class Logger {
  private logs: LogEntry[] = [];
  private maxInMemoryLogs = 1000;

  async log(entry: LogEntry) {
    const timestamp = new Date();
    const logMessage = `[${timestamp.toISOString()}] [${entry.level.toUpperCase()}] ${entry.message}`;
    
    // Выводим в консоль
    console.log(logMessage);

    // Сохраняем в память
    this.logs.push({ ...entry, metadata: { ...entry.metadata, timestamp } });
    
    // Ограничиваем размер массива
    if (this.logs.length > this.maxInMemoryLogs) {
      this.logs = this.logs.slice(-this.maxInMemoryLogs);
    }

    // Сохраняем в БД (AppLog)
    try {
      await prisma.appLog.create({
        data: {
          level: entry.level,
          message: entry.message,
          platform: entry.platform || null,
          metadata: entry.metadata ? JSON.stringify(entry.metadata) : null,
        },
      });
    } catch (error) {
      // Игнорируем ошибки БД для логов, чтобы не ломать приложение
      console.error("Ошибка при сохранении лога в БД:", error);
    }
  }

  info(message: string, platform?: string, metadata?: Record<string, any>) {
    return this.log({ level: LogLevel.INFO, message, platform, metadata });
  }

  warn(message: string, platform?: string, metadata?: Record<string, any>) {
    return this.log({ level: LogLevel.WARN, message, platform, metadata });
  }

  error(message: string, platform?: string, metadata?: Record<string, any>) {
    return this.log({ level: LogLevel.ERROR, message, platform, metadata });
  }

  success(message: string, platform?: string, metadata?: Record<string, any>) {
    return this.log({ level: LogLevel.SUCCESS, message, platform, metadata });
  }

  getLogs(limit: number = 100): LogEntry[] {
    return this.logs.slice(-limit);
  }

  clearLogs() {
    this.logs = [];
  }
}

export const logger = new Logger();

