import { Router } from 'express';
import { authorize, token, userinfo } from '../controllers/oauthController';
import { requireAuth } from '../middleware/auth';
import { jwks } from '../oidc';

const router = Router();

router.get('/authorize', requireAuth, authorize);
router.post('/token', token);
router.get('/userinfo', requireAuth, userinfo);
router.get('/jwks.json', (_req, res) => {
  // Signing keys are only created when they are actually needed.
  res.json(jwks());
});

export default router;
