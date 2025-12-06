const fs = require("fs");
const path = require("path");

const localLogRoute = path.join(process.cwd(), "logs");
const isLocal = process.env.NODE_ENV === "local" || process.env.NODE_ENV === "development";

/**
 * Logger class — supports local and S3 logging, with critical log handling
 */
class Logger {
  static logConfig = null;

  static setLogConfig(config) {
    Logger.logConfig = config;
  }

  static isEnabled() {
    return !!process.env.LOGGING_ENABLED && process.env.LOGGING_ENABLED !== "0";
  }

  static getRouteByFlag(flag) {
    if (!Logger.logConfig) {
      console.warn(`[Logger] Log config not loaded, using default for flag "${flag}"`);
      return {
        retention: "30d",
        category: "default",
        description: `Log for ${flag}`,
        path: `default/${flag}.log`,
        PCI_compliance: false,
        critical: false
      };
    }

    for (const category of Object.values(Logger.logConfig)) {
      const parentMeta = {
        retention: category.retention,
        category: category.category,
        description: category.description
      };
      const found = category.logs.find((log) => log.flag === flag);
      if (found) {
        return {
          ...parentMeta,
          ...found
        };
      }
    }
    throw new Error(`Log route for flag "${flag}" not found.`);
  }

  static writeLog({ flag, data = {}, action, critical = false, message = "" }) {
    if (!Logger.isEnabled()) return;

    const route = Logger.getRouteByFlag(flag);

    const finalCritical = critical || route.critical;

    const logEntry = {
      timestamp: new Date().toISOString(),
      flag,
      action,
      message,
      critical: finalCritical,
      data,
      retention: route.retention,
      PCI_compliance: route.PCI_compliance,
      description: route.description,
      category: route.category
    };

    if (Logger.isConsoleEnabled()) {
      console.log(`[Logger flag=${flag}]`, JSON.stringify(logEntry, null, 2));
    }

    const logPath = Logger.resolvePath(route.path, data);
    if (!logPath) return;

    const criticalPath = path.posix.join("critical", route.path);

    if (isLocal) {
      Logger.writeToLocal(logPath, logEntry);
      if (finalCritical) Logger.writeToLocal(criticalPath, logEntry);
    } else {
      Logger.writeToS3(logPath, logEntry);
      if (finalCritical) Logger.writeToS3(criticalPath, logEntry);
    }

    if (finalCritical) {
      Logger.notifySlack(logEntry);
    }
  }

  static writeLogs(logArray) {
    if (!Array.isArray(logArray)) {
      throw new Error("writeLogs expects an array of log entries");
    }
    for (const log of logArray) {
      Logger.writeLog(log);
    }
  }

  static resolvePath(template, data) {
    let logPath = template;

    const placeholders = Array.from(logPath.matchAll(/\{([^}]+)\}/g)).map((m) => m[1]);

    for (const placeholder of placeholders) {
      const [key, value] = placeholder.split(":").map((s) => s.trim());

      if (!(key in data)) {
        const errMsg = `Missing required key "${key}" in data for log path "${template}"`;
        console.error(errMsg);
        return null;
      }

      let replacement = data[key];

      switch (value) {
        case "DD-MM-YYYY": {
          const date = new Date(replacement);
          replacement =
            `${String(date.getDate()).padStart(2, "0")}-` +
            `${String(date.getMonth() + 1).padStart(2, "0")}-` +
            `${date.getFullYear()}`;
          break;
        }

        case "UID": {
          replacement = String(replacement);
          break;
        }

        default: {
          replacement = String(replacement);
          break;
        }
      }

      logPath = logPath.replace(`{${placeholder}}`, replacement);
    }

    return logPath;
  }

  static isConsoleEnabled() {
    return (
      (process.env.NODE_ENV === "local" || process.env.NODE_ENV === "development") &&
      process.env.LOGGING_CONSOLE_ENABLED === "1"
    );
  }

  static writeToLocal(relativePath, logEntry) {
    try {
      const fullPath = path.join(localLogRoute, relativePath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.appendFileSync(fullPath, JSON.stringify(logEntry) + "\n");
    } catch (err) {
      console.error(`[Logger] Failed to write log locally: ${err.message}`);
    }
  }

  static writeToS3(relativePath, logEntry) {
    // Lazy load AWS SDK only when needed
    try {
      const AWS = require("aws-sdk");

      const S3_BUCKET = process.env.S3_BUCKET || "";
      const S3_ROOT_PREFIX = process.env.S3_ROOT_PREFIX || "logs/";

      const s3 = new AWS.S3();

      const s3Key = path.posix.join(S3_ROOT_PREFIX, relativePath);
      const Body = JSON.stringify(logEntry) + "\n";

      const params = {
        Bucket: S3_BUCKET,
        Key: s3Key,
        Body
      };

      s3.putObject(params).promise().catch((err) => {
        console.error(`[Logger] Failed to write log to S3: ${err.message}`);
      });
    } catch (err) {
      console.error(`[Logger] AWS SDK not available or S3 write failed: ${err.message}`);
    }
  }

  static notifySlack(logEntry) {
    // Placeholder: implement your Slack notifier
    console.log(`[Logger] 🔔 Critical log posted to Slack:`, logEntry);
  }
}

module.exports = Logger;


