import { Router } from 'express';
import {
  blockUser,
  listAuditLog,
  listUsers,
  registerOAuthClient,
  revokeOAuthClientTokens,
  unblockUser,
  updateUserRole,
} from '../controllers/adminController';
import { requireAuth, requireScope } from '../middleware/auth';

const router = Router();

router.use(requireAuth);

router.get('/users', requireScope('admin:users'), listUsers);
router.patch('/users/:id/role', requireScope('admin:roles'), updateUserRole);
router.post('/users/:id/block', requireScope('admin:users'), blockUser);
router.post('/users/:id/unblock', requireScope('admin:users'), unblockUser);
router.get('/audit', requireScope('audit:read'), listAuditLog);
router.post('/oauth/clients', requireScope('admin:clients'), registerOAuthClient);
router.post(
  '/oauth/clients/:clientId/revoke-tokens',
  requireScope('admin:clients'),
  revokeOAuthClientTokens,
);

export default router;
