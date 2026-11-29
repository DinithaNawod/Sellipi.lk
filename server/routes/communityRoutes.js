import { Router } from 'express';
import { getPublicEvents, getPublicNotices, getPublicPartners } from '../controllers/communityController.js';

const router = Router();
router.get('/events', getPublicEvents);
router.get('/notices', getPublicNotices);
router.get('/partners', getPublicPartners);

export default router;
