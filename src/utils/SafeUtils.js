/**
 * Class SafeUtils
 *
 * A collection of defensive sanitizers, parsers, and helpers for safely handling untrusted inputs.
 */

class SafeUtils {

  static hasValue(value) {
    if (value === null || value === undefined)
      return false;

    if (typeof value === "string")
      return value.trim().length > 0;

    if (typeof value === "number")
      return !Number.isNaN(value);

    if (Array.isArray(value))
      return value.length > 0;

    if (typeof value === "object")
      return Object.keys(value).length > 0;

    return true;
  }

  /**
   * Sanitize and validate according to a schema.
   */
  static sanitizeValidate(args = {}) {
    const isPlainObject = (obj) =>
      obj !== null &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      Object.getPrototypeOf(obj) === Object.prototype;

    if (!isPlainObject(args)) {
      throw new TypeError("sanitizeValidate(): args must be a plain object");
    }

    const sanitizers = {
      int: SafeUtils.sanitizeInteger,
      integer: SafeUtils.sanitizeInteger,
      float: SafeUtils.sanitizeFloat,
      numeric: SafeUtils.sanitizeFloat,
      bool: SafeUtils.sanitizeBoolean,
      boolean: SafeUtils.sanitizeBoolean,
      string: SafeUtils.sanitizeTextField,
      text: SafeUtils.sanitizeTextField,
      array: SafeUtils.sanitizeArray,
      iterable: SafeUtils.sanitizeIterable,
      email: SafeUtils.sanitizeEmail,
      url: SafeUtils.sanitizeUrl,
      html: SafeUtils.sanitizeHtmlWithWhitelist,
      object: SafeUtils.sanitizeObject,
    };

    const result = {};

    for (const [key, rule] of Object.entries(args)) {
      if (!isPlainObject(rule) || typeof rule.type !== "string") {
        throw new TypeError(`sanitizeValidate(): invalid schema for "${key}"`);
      }

      const { value, type, required = false, default: defaultValue } = rule;
      const sanitizer = sanitizers[type.toLowerCase()];

      if (typeof sanitizer !== "function") {
        throw new TypeError(
          `sanitizeValidate(): unknown type "${type}" for "${key}"`
        );
      }

      if (!SafeUtils.hasValue(value)) {
        if (required) {
          throw new TypeError(`Missing required parameter: ${key}`);
        }

        const fallback = "default" in rule ? rule.default : null;
        const cleaned = fallback !== null ? sanitizer(fallback) : null;

        if (fallback !== null && cleaned === null) {
          throw new TypeError(`Invalid default for "${key}". Expected ${type}.`);
        }

        result[key] = cleaned;
        continue;
      }

      if (required && !SafeUtils.hasValue(value)) {
        throw new TypeError(`Missing required parameter: ${key}`);
      }

      const cleaned = sanitizer(value);

      if (cleaned === null) {
        throw new TypeError(`Invalid type for "${key}". Expected ${type}.`);
      }

      result[key] = cleaned;
    }

    return result;
  }

  static sanitizeUrl(val) {
    if (typeof val !== "string") return null;

    const input = val.trim();

    try {
      const url = new URL(input);

      if (
        (url.protocol !== "http:" && url.protocol !== "https:") ||
        url.href.length > 2048
      ) {
        return null;
      }

      return url.href;
    } catch {
      return null;
    }
  }

  static sanitizeTextField(val) {
    if (typeof val !== "string") return null;

    let str = val.trim();
    if (!str) return null;

    const controlChars = /[\x00-\x1F\x7F]/g;
    str = str.replace(/<[^>]*>/g, "").replace(controlChars, "").trim();

    return str.length > 0 ? str : null;
  }

  static sanitizeArray(input) {
    if (input == null) return [];

    const arr = Array.isArray(input) ? input : [input];

    return arr.filter(SafeUtils.hasValue);
  }

  static sanitizeString(val = "", escape = false) {
    let s = "";
    try {
      s = typeof val === "string" ? val : String(val);
    } catch {
      return "";
    }

    s = s.trim();

    if (escape) {
      s = s.replace(/[&<>"']/g, (chr) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        }[chr])
      );
    }

    return s;
  }

  static sanitizeInteger(val) {
    if (val == null) return null;

    if (typeof val === "number") {
      return Number.isInteger(val) && Number.isSafeInteger(val) ? val : null;
    }

    if (typeof val === "string") {
      const str = val.trim();

      if (!/^[+-]?\d+$/.test(str)) {
        return null;
      }

      const n = Number(str);

      return Number.isSafeInteger(n) ? n : null;
    }

    return null;
  }

  static sanitizeFloat(val) {
    if (val == null) return null;

    if (typeof val === "number") {
      return Number.isFinite(val) ? val : null;
    }

    if (typeof val === "string") {
      const str = val.trim();

      const floatPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

      if (!floatPattern.test(str)) {
        return null;
      }

      const n = Number(str);

      return Number.isFinite(n) ? n : null;
    }

    return null;
  }

  static sanitizeBoolean(val) {
    const TRUE_VALUES = new Set(["1", "true", "yes", "y", "on"]);
    const FALSE_VALUES = new Set(["0", "false", "no", "n", "off"]);

    if (typeof val === "boolean") {
      return val;
    }

    if (typeof val === "number") {
      if (val === 1) return true;
      if (val === 0) return false;
      return null;
    }

    if (typeof val === "string") {
      const s = val.trim().toLowerCase();

      if (TRUE_VALUES.has(s)) return true;
      if (FALSE_VALUES.has(s)) return false;
      return null;
    }

    return null;
  }

  static sanitizeObject(val) {
    const isPlainObject = (obj) =>
      Object.prototype.toString.call(obj) === "[object Object]";

    if (!isPlainObject(val)) {
      return null;
    }

    const dangerousKeyPattern = /^(?:__proto__|constructor|prototype)$/i;
    const result = {};

    for (const [key, v] of Object.entries(val)) {
      if (dangerousKeyPattern.test(key)) continue;
      result[key] = v;
    }

    return Object.keys(result).length > 0 ? result : null;
  }

  static sanitizeEmail(val) {
    if (typeof val !== "string") return null;

    const input = val.trim();

    if (input === "") return null;

    const atIndex = input.lastIndexOf("@");

    if (atIndex < 1 || atIndex === input.length - 1) return null;

    const local = input.slice(0, atIndex);
    const domain = input.slice(atIndex + 1);

    if (local.length > 64 || domain.length > 255) return null;

    if (
      domain.split(".").some((label) => label.length < 1 || label.length > 63)
    ) {
      return null;
    }

    const normalized = `${local}@${domain.toLowerCase()}`;

    const emailRegex = /^[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;

    if (!emailRegex.test(normalized)) return null;

    return normalized;
  }
}

module.exports = SafeUtils;


