import { Router } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { fileURLToPath } from 'url';
import { translateImage, translateRawText, translateBatch, getBrahmiModelStatus } from '../controllers/toolController.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const storage = multer.diskStorage({
  destination: path.join(__dirname, '..', 'uploads', 'originals'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png|webp|tiff|bmp/;
    if (allowed.test(path.extname(file.originalname).toLowerCase()) && allowed.test(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed (jpeg, png, webp, tiff, bmp)'));
    }
  },
});

// This endpoint is public and does real work (image processing + OCR + LLM call),
// so it is rate limited to curb abuse.
const toolLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests, please try again in a minute.' },
});

const batchTranslateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many translation requests. Please try again in a minute.' },
});

const router = Router();

router.post('/translate-image', toolLimiter, upload.single('image'), translateImage);
router.post('/translate-text', toolLimiter, translateRawText);
router.post('/translate-batch', batchTranslateLimiter, translateBatch);
router.get('/brahmi-model-info', getBrahmiModelStatus);

export default router;
