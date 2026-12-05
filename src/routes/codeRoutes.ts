import { Router } from 'express';
import {
  deleteCodeState,
  getCodePlan,
  getCodeState,
  putCodeState,
} from '../controllers/codeController';
import { requireAuth } from '../middleware/auth';

const router = Router();

// Congix Code reads the plan and merges its learning data through these.
router.get('/plan', requireAuth, getCodePlan);
router.get('/state', requireAuth, getCodeState);
router.put('/state', requireAuth, putCodeState);
router.delete('/state', requireAuth, deleteCodeState);

export default router;
