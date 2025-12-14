/**
 * Environment configurations for multi-environment testing
 * Configure URLs for local, staging, and production environments
 */

module.exports = {
  local: {
    name: 'Local',
    baseUrl: 'http://localhost:3000',
    description: 'Local development environment',
    requiresAuth: false
  },
  staging: {
    name: 'Staging',
    baseUrl: process.env.STAGING_URL || 'https://staging.example.com',
    description: 'Staging environment for testing',
    requiresAuth: true
  },
  production: {
    name: 'Production',
    baseUrl: process.env.PRODUCTION_URL || 'https://api.example.com',
    description: 'Production environment',
    requiresAuth: true
  }
};









