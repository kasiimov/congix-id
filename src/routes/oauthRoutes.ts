import { Router } from 'express';
import { authorize, consentDecision, consentPage, token, userinfo } from '../controllers/oauthController';
import { optionalAuth, requireAuth, requireUserOrClient } from '../middleware/auth';
import { jwks } from '../oidc';

const router = Router();

router.get('/authorize', optionalAuth, authorize);
// The consent decision and any long parameter list can be posted as a form.
router.post('/authorize', requireAuth, authorize);
// The consent page carries a short-lived ticket instead of a cookie session.
router.get('/consent', consentPage);
router.post('/consent', consentDecision);
router.post('/token', token);
router.get('/userinfo', requireUserOrClient, userinfo);
router.get('/jwks.json', (_req, res) => {
  // Signing keys are only created when they are actually needed.
  res.json(jwks());
});

export default router;
