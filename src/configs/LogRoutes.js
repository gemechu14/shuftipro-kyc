module.exports = {
  system: {
    retention: "180d",
    category: "system",
    description: "System-level events",
    logs: [
      {
        flag: "startup",
        path: "system/startup/{time:DD-MM-YYYY}.log",
        PCI_compliance: false,
        critical: false,
        description: "Application startup event"
      },
      {
        flag: "shutdown",
        path: "system/shutdown/{time:DD-MM-YYYY}.log",
        PCI_compliance: false,
        critical: true,
        description: "Application shutdown event"
      },
      {
        flag: "system_error",
        path: "system/error/{time:DD-MM-YYYY}.log",
        PCI_compliance: false,
        critical: true,
        description: "System error event"
      }
    ]
  },

  kyc: {
    retention: "90d",
    category: "kyc",
    description: "KYC verification events",
    logs: [
      {
        flag: "kyc_session_created",
        path: "kyc/session/{userId}/{time:DD-MM-YYYY}.log",
        PCI_compliance: true,
        critical: false,
        description: "KYC session created"
      },
      {
        flag: "kyc_session_reused",
        path: "kyc/session/{userId}/{time:DD-MM-YYYY}.log",
        PCI_compliance: false,
        critical: false,
        description: "KYC session reused (active or validated)"
      },
      {
        flag: "kyc_webhook_received",
        path: "kyc/webhook/{reference}/{time:DD-MM-YYYY}.log",
        PCI_compliance: true,
        critical: false,
        description: "Webhook received from ShuftiPro"
      },
      {
        flag: "kyc_rate_limit",
        path: "kyc/rate_limit/{userId}/{time:DD-MM-YYYY}.log",
        PCI_compliance: false,
        critical: true,
        description: "Rate limit exceeded for KYC session creation"
      },
      {
        flag: "kyc_signature_invalid",
        path: "kyc/errors/signature/{time:DD-MM-YYYY}.log",
        PCI_compliance: false,
        critical: true,
        description: "Invalid webhook signature detected"
      },
      {
        flag: "kyc_api_error",
        path: "kyc/errors/api/{time:DD-MM-YYYY}.log",
        PCI_compliance: false,
        critical: true,
        description: "ShuftiPro API error"
      },
      {
        flag: "kyc_status_updated",
        path: "kyc/status/{reference}/{time:DD-MM-YYYY}.log",
        PCI_compliance: false,
        critical: false,
        description: "KYC status manually updated"
      }
    ]
  }
};


