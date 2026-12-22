import { Router } from 'express';
import healthRoutes from './health.routes.js';
import apiRoutes from './api/index.js';
import dashboardAuthRoutes from './dashboardAuth.routes.js';

const router = Router();

router.use('/health', healthRoutes);\nrouter.use('/auth', dashboardAuthRoutes);
router.use('/api', apiRoutes);

export default router;
