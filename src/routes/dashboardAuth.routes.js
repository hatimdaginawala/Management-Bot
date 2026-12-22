import { Router } from 'express';
import * as ctrl from '../controllers/dashboardAuth.controller.js';
import { asyncHandler } from '../utils/asyncHandler.js';
const router = Router();
router.get('/discord', ctrl.login);
router.get('/discord/callback', asyncHandler(ctrl.callback));
router.post('/logout', asyncHandler(ctrl.logout));
router.get('/me', asyncHandler(ctrl.status));
export default router;
