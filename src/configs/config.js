require('dotenv').config();

module.exports = {
  // Server config
  port: process.env.PORT || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',

  // ScyllaDB config
  scylla: {
    contactPoints: (process.env.SCYLLA_CONTACT_POINTS || '127.0.0.1:19042').split(','),
    localDataCenter: process.env.SCYLLA_LOCAL_DC || 'datacenter1',
    keyspace: process.env.SCYLLA_KEYSPACE || 'my_app',
  },

  // ngrok config
  ngrok: {
    authtoken: process.env.NGROK_AUTHTOKEN || null,
    url: process.env.NGROK_URL || null, // Use existing ngrok URL if already running
  },

  // ShuftiPro config
  shufti: {
    clientId: process.env.SHUFTI_CLIENT_ID || '',
    secretKey: process.env.SHUFTI_SECRET_KEY || '',
    apiUrl: process.env.SHUFTI_API_URL || 'https://api.shuftipro.com/',
    callbackUrl: process.env.SHUFTI_CALLBACK_URL || '',
    redirectUrl: process.env.SHUFTI_REDIRECT_URL || '',
    table: process.env.SHUFTI_TABLE || 'kyc_shufti',
    perMinuteLimit: parseInt(process.env.SHUFTI_PER_MINUTE_LIMIT || '3', 10),
  }
};

