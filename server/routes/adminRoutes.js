import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { stats, listUsers, updateUser, listNotes, reviewNote } from '../controllers/adminController.js';
import { updateSiteContent, uploadSiteVideo } from '../controllers/siteContentController.js';
import {
  adminListEvents,
  adminCreateEvent,
  adminUpdateEvent,
  adminDeleteEvent,
  adminListNotices,
  adminCreateNotice,
  adminUpdateNotice,
  adminDeleteNotice,
  adminListPartners,
  adminCreatePartner,
  adminUpdatePartner,
  adminDeletePartner,
} from '../controllers/communityController.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VIDEOS_DIR = path.join(__dirname, '..', 'uploads', 'videos');
const MEDIA_DIR = path.join(__dirname, '..', 'uploads', 'media');
fs.mkdirSync(VIDEOS_DIR, { recursive: true });
fs.mkdirSync(MEDIA_DIR, { recursive: true });

const mediaStorage = multer.diskStorage({
  destination: MEDIA_DIR,
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.png';
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  },
});

const uploadMediaImage = multer({
  storage: mediaStorage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (_req, file, cb) => {
    const allowedExt = /^\.(jpe?g|png|webp|gif|svg|bmp)$/i;
    const allowedMime = /^image\/(jpeg|jpg|png|webp|gif|svg\+xml|bmp)$/i;
    if (allowedExt.test(path.extname(file.originalname)) && allowedMime.test(file.mimetype)) {
      cb(null, true);
    } else {
      const err = new Error('Only image files are allowed (JPG, PNG, WebP, GIF, SVG, BMP).');
      err.statusCode = 400;
      cb(err);
    }
  },
});

const videoStorage = multer.diskStorage({
  destination: VIDEOS_DIR,
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.mp4';
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  },
});

const uploadVideo = multer({
  storage: videoStorage,
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB
  fileFilter: (_req, file, cb) => {
    const allowedExt = /^\.(mp4|webm|ogg|ogv|mov|m4v)$/i;
    const allowedMime = /^video\/(mp4|webm|ogg|quicktime|x-m4v)$/i;
    if (allowedExt.test(path.extname(file.originalname)) && allowedMime.test(file.mimetype)) {
      cb(null, true);
    } else {
      const err = new Error('Only video files are allowed (MP4, WebM, OGG, MOV, M4V).');
      err.statusCode = 400;
      cb(err);
    }
  },
});

const router = Router();
router.use(requireAuth, requireRole('admin'));
router.put('/site-content', updateSiteContent);
router.post('/site-content/upload-video', uploadVideo.single('video'), uploadSiteVideo);
router.get('/stats', stats);
router.get('/users', listUsers);
router.patch('/users/:id', updateUser);
router.get('/notes', listNotes);
router.patch('/notes/:id', reviewNote);

// Events, Notices & Partners management
router.get('/events', adminListEvents);
router.post('/events', uploadMediaImage.single('image'), adminCreateEvent);
router.put('/events/:id', uploadMediaImage.single('image'), adminUpdateEvent);
router.delete('/events/:id', adminDeleteEvent);

router.get('/notices', adminListNotices);
router.post('/notices', adminCreateNotice);
router.put('/notices/:id', adminUpdateNotice);
router.delete('/notices/:id', adminDeleteNotice);

router.get('/partners', adminListPartners);
router.post('/partners', uploadMediaImage.single('image'), adminCreatePartner);
router.put('/partners/:id', uploadMediaImage.single('image'), adminUpdatePartner);
router.delete('/partners/:id', adminDeletePartner);

export default router;
