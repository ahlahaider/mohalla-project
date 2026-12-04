import 'dotenv/config';

const env = process.env;

export const config = {
  port: env.PORT || 4000,
  mongoUri: env.MONGO_URI,
  jwtSecret: env.JWT_SECRET || 'dev-only-secret-change-me',
  tokenExpiry: '180d',

  otp: {
    emailMode: env.OTP_EMAIL_MODE === 'demo' ? 'demo' : 'gmail',
    smsMode: env.OTP_SMS_MODE || 'demo',
    whatsappMode: env.OTP_WHATSAPP_MODE || 'demo',
    demoCode: '1234',
  },

  gmail: {
    user: env.GMAIL_USER,
    appPassword: env.GMAIL_APP_PASSWORD,
  },

  twilio: {
    accountSid: env.TWILIO_ACCOUNT_SID,
    authToken: env.TWILIO_AUTH_TOKEN,
    whatsappFrom: env.TWILIO_WHATSAPP_FROM || '+14155238886', // Twilio's shared sandbox number
  },

  meta: {
    accessToken: env.META_WA_ACCESS_TOKEN,
    phoneNumberId: env.META_WA_PHONE_NUMBER_ID,
    template: env.META_WA_TEMPLATE || 'mohalla_code', // an approved "Authentication" template
    language: env.META_WA_TEMPLATE_LANG || 'en',
    apiVersion: env.META_WA_API_VERSION || 'v23.0',
  },
};
