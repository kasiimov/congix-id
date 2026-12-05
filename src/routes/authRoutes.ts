import { Router } from 'express';
import {
  listUserSessions,
  login,
  logout,
  logoutAll,
  me,
  refresh,
  register,
  revokeSession,
} from '../controllers/authController';
import {
  changePassword,
  confirmEmailVerification,
  confirmPasswordReset,
  deleteAccount,
  requestEmailVerification,
  updateMe,
  requestPasswordReset,
} from '../controllers/accountController';
import {
  disableTwoFactor,
  enableTwoFactor,
  setupTwoFactor,
  twoFactorStatus,
  verifyTwoFactor,
} from '../controllers/twoFactorController';
import {
  exchangeSocialCode,
  listSocialProviders,
  socialCallback,
  startSocialLogin,
} from '../controllers/socialController';
import { requireAuth } from '../middleware/auth';
import { rateLimit } from '../rateLimit';
import { config } from '../config';

const router = Router();

const ipLimit = rateLimit({
  scope: 'auth-ip',
  windowMs: config.rateLimitWindowMs,
  max: config.rateLimitMax,
  key: (req) => req.ip ?? 'unknown',
});

// Per account, not just per IP: guessing one password must not lock out other
// users, and many IPs against one account are still stopped.
const loginAccountLimit = rateLimit({
  scope: 'login-ip-account',
  windowMs: config.rateLimitWindowMs,
  max: config.loginRateLimitMax,
  key: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return `${req.ip ?? 'unknown'}|${email}`;
  },
});

router.post('/register', ipLimit, register);
router.post('/login', ipLimit, loginAccountLimit, login);
router.post('/refresh', ipLimit, refresh);
router.post('/logout', logout);
router.post('/logout-all', requireAuth, logoutAll);
router.post('/verify-email/request', ipLimit, requestEmailVerification);
router.post('/verify-email/confirm', confirmEmailVerification);
router.post('/password/reset/request', ipLimit, requestPasswordReset);
router.post('/password/reset/confirm', confirmPasswordReset);
router.post('/password/change', requireAuth, changePassword);
// Social sign-in: the browser is redirected to the provider and comes back
// with a one-time code that the SPA exchanges for tokens.
router.get('/oauth/providers', listSocialProviders);
router.post('/oauth/exchange', ipLimit, exchangeSocialCode);
router.get('/oauth/:provider/callback', socialCallback);
router.get('/oauth/:provider', startSocialLogin);

router.get('/2fa', requireAuth, twoFactorStatus);
router.post('/2fa/verify', ipLimit, verifyTwoFactor);
router.post('/2fa/setup', requireAuth, setupTwoFactor);
router.post('/2fa/enable', requireAuth, enableTwoFactor);
router.post('/2fa/disable', requireAuth, disableTwoFactor);
router.get('/me', requireAuth, me);
router.patch('/me', requireAuth, updateMe);
router.delete('/me', requireAuth, deleteAccount);
router.get('/sessions', requireAuth, listUserSessions);
router.delete('/sessions/:id', requireAuth, revokeSession);

export default router;
