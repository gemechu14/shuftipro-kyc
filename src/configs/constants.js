/**
 * Constants for ShuftiPro KYC Integration
 * Centralizes status strings, event types, and validation rules
 */

// Webhook event types (allowlist for validation)
const WEBHOOK_EVENTS = Object.freeze({
  REQUEST_PENDING: 'request.pending',
  REQUEST_RECEIVED: 'request.received',
  REQUEST_INVALID: 'request.invalid',
  REQUEST_TIMEOUT: 'request.timeout',
  VERIFICATION_PENDING: 'verification.pending',
  VERIFICATION_ACCEPTED: 'verification.accepted',
  VERIFICATION_DECLINED: 'verification.declined',
  VERIFICATION_CANCELLED: 'verification.cancelled',
  VERIFICATION_TIMEOUT: 'verification.timeout',
  VERIFICATION_STATUS_PENDING: 'verification.status.pending'
});

// Status types for database records
const STATUS_TYPES = Object.freeze({
  REQUEST_PENDING: 'request.pending',
  REQUEST_RECEIVED: 'request.received',
  REQUEST_INVALID: 'request.invalid',
  REQUEST_TIMEOUT: 'request.timeout',
  VERIFICATION_PENDING: 'verification.pending',
  VERIFICATION_ACCEPTED: 'verification.accepted',
  VERIFICATION_DECLINED: 'verification.declined',
  VERIFICATION_CANCELLED: 'verification.cancelled',
  VERIFICATION_TIMEOUT: 'verification.timeout',
  VERIFICATION_STATUS_PENDING: 'verification.status.pending'
});

// Terminal statuses (verification cannot proceed beyond these)
const TERMINAL_STATUSES = Object.freeze([
  STATUS_TYPES.VERIFICATION_ACCEPTED,
  STATUS_TYPES.VERIFICATION_DECLINED,
  STATUS_TYPES.VERIFICATION_CANCELLED,
  STATUS_TYPES.REQUEST_TIMEOUT,
  STATUS_TYPES.VERIFICATION_TIMEOUT
]);

// Active statuses (verification in progress)
const ACTIVE_STATUSES = Object.freeze([
  STATUS_TYPES.REQUEST_PENDING,
  STATUS_TYPES.VERIFICATION_PENDING,
  STATUS_TYPES.REQUEST_RECEIVED,
  STATUS_TYPES.VERIFICATION_STATUS_PENDING
]);

// Inactive statuses (skip these when checking existing sessions)
const INACTIVE_STATUSES = Object.freeze([
  STATUS_TYPES.REQUEST_TIMEOUT,
  STATUS_TYPES.VERIFICATION_TIMEOUT,
  STATUS_TYPES.VERIFICATION_DECLINED,
  STATUS_TYPES.VERIFICATION_CANCELLED
]);

// Record types in database
const RECORD_TYPES = Object.freeze({
  META: 'meta',
  VERIFICATION_REQUEST: 'verification_request',
  WEBHOOK_EVENT: 'webhook_event',
  STATUS_CHANGE: 'status_change'
});

// API configuration
const API_CONFIG = Object.freeze({
  DEFAULT_TIMEOUT_MS: 30000, // 30 seconds
  MAX_RETRIES: 3,
  INITIAL_RETRY_DELAY_MS: 100, // Initial retry delay (exponential backoff)
  SESSION_TIMEOUT_MINUTES: 30,
  SESSION_CREATION_TIMEOUT_MS: 45000 // 45 seconds
});

// Validation helpers
const isValidWebhookEvent = (event) => {
  return Object.values(WEBHOOK_EVENTS).includes(event);
};

const isTerminalStatus = (status) => {
  return TERMINAL_STATUSES.includes(status);
};

const isActiveStatus = (status) => {
  return ACTIVE_STATUSES.includes(status);
};

module.exports = {
  WEBHOOK_EVENTS,
  STATUS_TYPES,
  TERMINAL_STATUSES,
  ACTIVE_STATUSES,
  INACTIVE_STATUSES,
  RECORD_TYPES,
  API_CONFIG,
  isValidWebhookEvent,
  isTerminalStatus,
  isActiveStatus
};

