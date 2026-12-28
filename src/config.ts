const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`Missing env variable ${k}`); return v; };
export const env = {
  prod: process.env.NODE_ENV === 'production', port: Number(process.env.PORT) || 5000,
  origins: need('FRONTEND_URL').split(',').map(s => s.trim().replace(/\/+$/, '')), mongo: need('MONGODB_URI'), db: process.env.MONGODB_DB || 'unifymlp', jwt: need('JWT_ACCESS_SECRET'),
  gemini: process.env.GEMINI_API_KEY?.trim(), geminiModel: process.env.GEMINI_MODEL || 'gemini-3.8-flash', geminiFallback: process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite', eroq: process.env.EROQ_API_KEY?.trim(), google: process.env.GOOGLE_CLIENT_ID, paystack: process.env.PAYSTACK_SECRET_KEY,
  adminEmail: process.env.ADMIN_EMAIL?.toLowerCase(), adminPassword: process.env.ADMIN_PASSWORD,
};
