/*
 * Methods:
 *    add_error() — Add an error entry to the error log.
 *    has_errors() — Check if any errors have been logged.
 *    get_all_errors() — Retrieve all logged errors.
 *    clear() — Clear all logged errors.
 */

/**
 * Class ErrorHandler
 *
 * Handles error logging, storage, and retrieval for the application.
 *
 * @link https://docs.example.com/ErrorHandler #TODO
 */
class ErrorHandler {
  /**
   * Static array to store error entries.
   *
   * @type {Array<object>}
   */
  static errors = [];

  /**
   * Add an error entry to the error log.
   *
   * Creates a timestamp and stores the error message with additional data.
   *
   * @author Linden May
   * @version 1.0.0
   * @since -
   * @updated -
   * @link https://docs.example.com/ErrorHandler#add_error #TODO
   *
   * @param {string} message - The error message to log.
   * @param {object} [data={}] - Optional additional error details.
   *
   * @returns {void} Logs the error in the internal array.
   */
  static add_error(message, data = {}) {
    // Create a timestamp for the error
    const timestamp = new Date().toISOString();

    // Insert the error entry into the errors array
    this.errors.push({ message, data, timestamp });
  }

  /**
   * Check if any errors have been logged.
   *
   * Returns a boolean indicating whether the error log contains entries.
   *
   * @author Linden May
   * @version 1.0.0
   * @since -
   * @updated -
   * @link https://docs.example.com/ErrorHandler#has_errors #TODO
   *
   * @returns {boolean} True if there are logged errors, false otherwise.
   */
  static has_errors() {
    // Return true if there are any logged errors
    return this.errors.length > 0;
  }

  /**
   * Retrieve all logged errors.
   *
   * Returns the full list of recorded error objects.
   *
   * @author Linden May
   * @version 1.0.0
   * @since -
   * @updated -
   * @link https://docs.example.com/ErrorHandler#get_all_errors #TODO
   *
   * @returns {Array} An array containing all logged error entries.
   */
  static get_all_errors() {
    // Return the complete list of logged errors
    return this.errors;
  }

  /**
   * Clear all logged errors.
   *
   * Resets the internal errors array to an empty state.
   *
   * @author Linden May
   * @version 1.0.0
   * @since -
   * @updated -
   * @link https://docs.example.com/ErrorHandler#clear #TODO
   *
   * @returns {void} Empties the stored error logs.
   */
  static clear() {
    // Reset the errors array to an empty list
    this.errors = [];
  }
}

module.exports = ErrorHandler;
