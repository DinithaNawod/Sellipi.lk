import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Event from '../models/Event.js';
import Notice from '../models/Notice.js';
import Partner from '../models/Partner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
const LOCAL_MEDIA_PATTERN = /^\/uploads\/media\/[a-zA-Z0-9._-]+$/;

async function removeLocalMedia(urlPath) {
  if (typeof urlPath === 'string' && LOCAL_MEDIA_PATTERN.test(urlPath) && !urlPath.includes('..')) {
    const filePath = path.join(UPLOADS_DIR, '..', urlPath);
    await fs.unlink(filePath).catch(() => {});
  }
}

function parseBool(value, fallback) {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

// ---- Public Endpoints ----

export async function getPublicEvents(_req, res, next) {
  try {
    const events = await Event.find({ isActive: true }).sort({ date: -1, createdAt: -1 }).lean();
    res.set('Cache-Control', 'no-store');
    res.json({ events });
  } catch (err) { next(err); }
}

export async function getPublicNotices(_req, res, next) {
  try {
    const notices = await Notice.find({ isActive: true }).sort({ isPinned: -1, date: -1, createdAt: -1 }).lean();
    res.set('Cache-Control', 'no-store');
    res.json({ notices });
  } catch (err) { next(err); }
}

export async function getPublicPartners(_req, res, next) {
  try {
    const partners = await Partner.find({ isActive: true }).sort({ order: 1, createdAt: 1 }).lean();
    res.set('Cache-Control', 'no-store');
    res.json({ partners });
  } catch (err) { next(err); }
}

// ---- Admin Events CRUD ----

export async function adminListEvents(_req, res, next) {
  try {
    const events = await Event.find().sort({ date: -1, createdAt: -1 }).lean();
    res.json({ events });
  } catch (err) { next(err); }
}

export async function adminCreateEvent(req, res, next) {
  try {
    const imageUrl = req.file ? `/uploads/media/${req.file.filename}` : '';
    const event = await Event.create({
      title: req.body.title,
      date: req.body.date,
      time: req.body.time || '',
      location: req.body.location || '',
      description: req.body.description || '',
      imageUrl,
      isActive: parseBool(req.body.isActive, true),
    });
    res.status(201).json({ event });
  } catch (err) {
    if (req.file) await fs.unlink(req.file.path).catch(() => {});
    next(err);
  }
}

export async function adminUpdateEvent(req, res, next) {
  try {
    const existing = await Event.findById(req.params.id);
    if (!existing) {
      if (req.file) await fs.unlink(req.file.path).catch(() => {});
      const e = new Error('Event not found');
      e.statusCode = 404;
      return next(e);
    }

    const oldImageUrl = existing.imageUrl;
    const removeImage = parseBool(req.body.removeImage, false);
    let nextImageUrl = existing.imageUrl;
    if (req.file) {
      nextImageUrl = `/uploads/media/${req.file.filename}`;
    } else if (removeImage) {
      nextImageUrl = '';
    }

    existing.title = req.body.title ?? existing.title;
    if (req.body.date !== undefined) existing.date = req.body.date;
    if (req.body.time !== undefined) existing.time = req.body.time;
    if (req.body.location !== undefined) existing.location = req.body.location;
    if (req.body.description !== undefined) existing.description = req.body.description;
    if (req.body.isActive !== undefined) existing.isActive = parseBool(req.body.isActive, existing.isActive);
    existing.imageUrl = nextImageUrl;

    await existing.save();

    if (oldImageUrl && oldImageUrl !== nextImageUrl) {
      await removeLocalMedia(oldImageUrl);
    }

    res.json({ event: existing });
  } catch (err) {
    if (req.file) await fs.unlink(req.file.path).catch(() => {});
    next(err);
  }
}

export async function adminDeleteEvent(req, res, next) {
  try {
    const deleted = await Event.findByIdAndDelete(req.params.id);
    if (!deleted) {
      const e = new Error('Event not found');
      e.statusCode = 404;
      return next(e);
    }
    await removeLocalMedia(deleted.imageUrl);
    res.json({ message: 'Event deleted successfully', id: req.params.id });
  } catch (err) { next(err); }
}

// ---- Admin Notices CRUD ----

export async function adminListNotices(_req, res, next) {
  try {
    const notices = await Notice.find().sort({ isPinned: -1, date: -1, createdAt: -1 }).lean();
    res.json({ notices });
  } catch (err) { next(err); }
}

export async function adminCreateNotice(req, res, next) {
  try {
    const notice = await Notice.create({
      title: req.body.title,
      content: req.body.content,
      category: req.body.category || 'Special Notice',
      date: req.body.date || new Date(),
      isPinned: parseBool(req.body.isPinned, false),
      isActive: parseBool(req.body.isActive, true),
    });
    res.status(201).json({ notice });
  } catch (err) { next(err); }
}

export async function adminUpdateNotice(req, res, next) {
  try {
    const existing = await Notice.findById(req.params.id);
    if (!existing) {
      const e = new Error('Notice not found');
      e.statusCode = 404;
      return next(e);
    }

    if (req.body.title !== undefined) existing.title = req.body.title;
    if (req.body.content !== undefined) existing.content = req.body.content;
    if (req.body.category !== undefined) existing.category = req.body.category;
    if (req.body.date !== undefined) existing.date = req.body.date;
    if (req.body.isPinned !== undefined) existing.isPinned = parseBool(req.body.isPinned, existing.isPinned);
    if (req.body.isActive !== undefined) existing.isActive = parseBool(req.body.isActive, existing.isActive);

    await existing.save();
    res.json({ notice: existing });
  } catch (err) { next(err); }
}

export async function adminDeleteNotice(req, res, next) {
  try {
    const deleted = await Notice.findByIdAndDelete(req.params.id);
    if (!deleted) {
      const e = new Error('Notice not found');
      e.statusCode = 404;
      return next(e);
    }
    res.json({ message: 'Notice deleted successfully', id: req.params.id });
  } catch (err) { next(err); }
}

// ---- Admin Partners CRUD ----

export async function adminListPartners(_req, res, next) {
  try {
    const partners = await Partner.find().sort({ order: 1, createdAt: 1 }).lean();
    res.json({ partners });
  } catch (err) { next(err); }
}

export async function adminCreatePartner(req, res, next) {
  try {
    if (!req.file) {
      const e = new Error('Please upload a partner photo from your PC.');
      e.statusCode = 400;
      return next(e);
    }
    const partner = await Partner.create({
      name: req.body.name,
      imageUrl: `/uploads/media/${req.file.filename}`,
      order: Number.isFinite(Number(req.body.order)) ? Number(req.body.order) : 0,
      isActive: parseBool(req.body.isActive, true),
    });
    res.status(201).json({ partner });
  } catch (err) {
    if (req.file) await fs.unlink(req.file.path).catch(() => {});
    next(err);
  }
}

export async function adminUpdatePartner(req, res, next) {
  try {
    const existing = await Partner.findById(req.params.id);
    if (!existing) {
      if (req.file) await fs.unlink(req.file.path).catch(() => {});
      const e = new Error('Partner not found');
      e.statusCode = 404;
      return next(e);
    }

    const oldImageUrl = existing.imageUrl;
    if (req.body.name !== undefined) existing.name = req.body.name;
    if (req.body.order !== undefined && Number.isFinite(Number(req.body.order))) {
      existing.order = Number(req.body.order);
    }
    if (req.body.isActive !== undefined) existing.isActive = parseBool(req.body.isActive, existing.isActive);
    if (req.file) {
      existing.imageUrl = `/uploads/media/${req.file.filename}`;
    }

    await existing.save();

    if (req.file && oldImageUrl && oldImageUrl !== existing.imageUrl) {
      await removeLocalMedia(oldImageUrl);
    }

    res.json({ partner: existing });
  } catch (err) {
    if (req.file) await fs.unlink(req.file.path).catch(() => {});
    next(err);
  }
}

export async function adminDeletePartner(req, res, next) {
  try {
    const deleted = await Partner.findByIdAndDelete(req.params.id);
    if (!deleted) {
      const e = new Error('Partner not found');
      e.statusCode = 404;
      return next(e);
    }
    await removeLocalMedia(deleted.imageUrl);
    res.json({ message: 'Partner deleted successfully', id: req.params.id });
  } catch (err) { next(err); }
}
