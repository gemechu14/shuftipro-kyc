/**
 * KYC Parent Handler - Listen for verification completion messages from iframe/popup
 * 
 * Usage in parent page:
 * <script src="/kyc-parent-handler.js"></script>
 * <script>
 *   window.addEventListener('load', () => {
 *     initKYCParentHandler({
 *       onSuccess: (data) => console.log('KYC Success:', data),
 *       onFailed: (data) => console.log('KYC Failed:', data),
 *       onComplete: (data) => console.log('KYC Complete:', data)
 *     });
 *   });
 * </script>
 */

(function(window) {
  'use strict';



  /**
   * Initialize KYC parent handler
   * @param {Object} options - Configuration options
   * @param {Function} options.onSuccess - Callback for successful verification
   * @param {Function} options.onFailed - Callback for failed verification
   * @param {Function} options.onComplete - Callback for any completion (success or fail)
   * @param {Function} options.onProceed - Callback when proceed button is clicked
   * @param {Function} options.onRouteChange - Custom route change handler (overrides default)
   * @param {Boolean} options.autoNavigate - Automatically navigate to route (default: true)
   */
  function initKYCParentHandler(options = {}) {
    const config = {
      onSuccess: options.onSuccess || null,
      onFailed: options.onFailed || null,
      onComplete: options.onComplete || null,
      onProceed: options.onProceed || null,
      onRouteChange: options.onRouteChange || null,
      autoNavigate: options.autoNavigate !== false
    };

    // Handle route change event
    function handleRouteChangeEvent(route, data) {
      console.log('[KYC Parent Handler] Route change requested:', route, data);

      // Call custom handler if provided
      if (config.onRouteChange) {
        config.onRouteChange(route, data);
        return;
      }

      // Default behavior: use window.location to navigate
      if (config.autoNavigate) {
        window.location.href = route;
      }
    }

    // Listen for messages from iframe/popup
    function handleMessage(event) {
      // Security: In production, validate event.origin
      // if (event.origin !== 'https://your-domain.com') return;

      const message = event.data;

      // Handle KYC_VERIFICATION_DONE event (from success page in container iframe)
      if (message && message.type === 'KYC_VERIFICATION_DONE') {
        console.log('[KYC Parent Handler] Received DONE event:', message);

        const isSuccess = message.status === 'success';

        // Call appropriate callbacks
        if (isSuccess && config.onSuccess) {
          config.onSuccess(message);
        } else if (!isSuccess && config.onFailed) {
          config.onFailed(message);
        }

        if (config.onComplete) {
          config.onComplete(message);
        }

        // Handle route change if provided
        if (message.route) {
          handleRouteChangeEvent(message.route, message);
        }
      }

      // Handle KYC_PROCEED_CLICKED event (when user clicks proceed button)
      if (message && message.type === 'KYC_PROCEED_CLICKED') {
        console.log('[KYC Parent Handler] Proceed button clicked:', message);

        if (config.onProceed) {
          config.onProceed(message);
        }
      }

      // Legacy support: Check if it's our KYC message
      if (message && message.type === 'KYC_VERIFICATION_COMPLETE') {
        const { data } = message;
        
        console.log('[KYC Parent Handler] Received verification complete (legacy):', data);

        //DETERMINE IF SUCCESS OR FAILURE 
        const isSuccess = data.status === 'verification.accepted' || 
                         data.status === 'accepted' || 
                         data.verificationResult === '1';

        // Call appropriate callbacks
        if (isSuccess && config.onSuccess) {
          config.onSuccess(data);
        } else if (!isSuccess && config.onFailed) {
          config.onFailed(data);
        }

        if (config.onComplete) {
          config.onComplete(data);
        }

        // Handle route change
        if (data.route) {
          handleRouteChangeEvent(data.route, data);
        }
      }
    }

    // Add event listener
    window.addEventListener('message', handleMessage);

    console.log('[KYC Parent Handler] Initialized and listening for verification messages');

    // Return cleanup function
    return function cleanup() {
      window.removeEventListener('message', handleMessage);
      console.log('[KYC Parent Handler] Cleaned up event listener');
    };
  }

  // Export to window
  window.initKYCParentHandler = initKYCParentHandler;

})(window);

