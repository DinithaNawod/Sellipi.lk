import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Plus, Pencil, Trash2, Upload, Loader2, AlertCircle, X, MapPin, Clock } from 'lucide-react';
import {
  fetchAdminEvents,
  createAdminEvent,
  updateAdminEvent,
  deleteAdminEvent,
  getApiErrorMessage,
  type SiteEvent,
} from '../services/api';
import { formatDate } from '../utils/formatters';

const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const ACCEPTED_EXTS = /\.(jpe?g|png|webp|gif|svg|bmp)$/i;

const toInputDate = (iso?: string) => {
  if (!iso) return new Date().toISOString().slice(0, 10);
  return new Date(iso).toISOString().slice(0, 10);
};

export default function AdminEvents() {
  const [events, setEvents] = useState<SiteEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SiteEvent | null>(null);
  const [deleting, setDeleting] = useState<SiteEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const [title, setTitle] = useState('');
  const [date, setDate] = useState(toInputDate());
  const [time, setTime] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [existingImageUrl, setExistingImageUrl] = useState('');
  const [removeImage, setRemoveImage] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const localPreview = useMemo(() => (imageFile ? URL.createObjectURL(imageFile) : ''), [imageFile]);
  useEffect(() => {
    if (!localPreview) return;
    return () => URL.revokeObjectURL(localPreview);
  }, [localPreview]);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setEvents(await fetchAdminEvents());
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load events.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setDate(toInputDate());
    setTime('');
    setLocation('');
    setDescription('');
    setIsActive(true);
    setImageFile(null);
    setExistingImageUrl('');
    setRemoveImage(false);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (ev: SiteEvent) => {
    setEditing(ev);
    setTitle(ev.title);
    setDate(toInputDate(ev.date));
    setTime(ev.time || '');
    setLocation(ev.location || '');
    setDescription(ev.description || '');
    setIsActive(ev.isActive);
    setImageFile(null);
    setExistingImageUrl(ev.imageUrl || '');
    setRemoveImage(false);
    setFormError('');
    setModalOpen(true);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/') && !ACCEPTED_EXTS.test(file.name)) {
      setFormError('Please select a valid image file (JPG, PNG, WebP, GIF, SVG, BMP).');
      return;
    }
    if (file.size > MAX_IMAGE_SIZE) {
      setFormError('Image is too large. Maximum file size is 10 MB.');
      return;
    }
    setFormError('');
    setImageFile(file);
    setRemoveImage(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      if (editing) {
        await updateAdminEvent(editing._id, {
          title,
          date,
          time,
          location,
          description,
          isActive,
          imageFile,
          removeImage,
        });
      } else {
        await createAdminEvent({
          title,
          date,
          time,
          location,
          description,
          isActive,
          imageFile,
        });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Failed to save event.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteAdminEvent(deleting._id);
      setDeleting(null);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to delete event.'));
    } finally {
      setBusy(false);
    }
  };

  const previewUrl = localPreview || (!removeImage ? existingImageUrl : '');
  const inputCls = 'w-full px-3 py-2 text-sm border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-amber-500/50 focus:border-amber-500 bg-white';
  const labelCls = 'block text-xs font-medium text-stone-500 uppercase tracking-wider mb-1';

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <p className="admin-eyebrow">MEDIA CENTER</p>
          <h1 className="text-2xl font-semibold text-stone-800 flex items-center gap-2 mt-1">
            <Calendar className="w-6 h-6 text-[#880404]" />
            Events Management
          </h1>
          <p className="text-stone-500 text-sm mt-1">
            Add and manage public events displayed on the Home page ({events.length} total).
          </p>
        </div>
        <button
          onClick={openCreate}
          className="flex items-center gap-2 px-4 py-2 bg-[#880404] text-white text-sm font-medium rounded hover:bg-[#650202] transition-colors shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Add Event
        </button>
      </div>

      {error && (
        <div className="mb-4 flex items-center gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="bg-white border border-stone-200 rounded-xl shadow-sm overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-20 text-stone-400">
            <Loader2 className="w-6 h-6 animate-spin mr-2" />
            Loading events…
          </div>
        ) : events.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-stone-400">
            <Calendar className="w-8 h-8 mb-2 opacity-60" />
            <p className="text-sm">No events added yet.</p>
            <button onClick={openCreate} className="mt-3 text-sm text-[#880404] underline hover:no-underline">
              Create your first event
            </button>
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {events.map((ev) => (
              <div key={ev._id} className="p-4 flex flex-col sm:flex-row sm:items-center gap-4 hover:bg-stone-50/70 transition-colors">
                {ev.imageUrl ? (
                  <img src={ev.imageUrl} alt={ev.title} className="w-full sm:w-28 h-24 object-cover rounded-lg border border-stone-200 shrink-0" />
                ) : (
                  <div className="w-full sm:w-28 h-24 rounded-lg border border-stone-200 bg-stone-100 flex items-center justify-center text-stone-400 shrink-0">
                    <Calendar className="w-6 h-6" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-stone-800 text-base">{ev.title}</h2>
                    <span className={`status-badge ${ev.isActive ? 'active' : 'suspended'}`}>
                      {ev.isActive ? 'Visible' : 'Hidden'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-500 mt-1.5">
                    <span className="inline-flex items-center gap-1"><Calendar className="w-3.5 h-3.5" />{formatDate(ev.date)}</span>
                    {ev.time && <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{ev.time}</span>}
                    {ev.location && <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{ev.location}</span>}
                  </div>
                  {ev.description && (
                    <p className="text-xs text-stone-600 mt-2 line-clamp-2">{ev.description}</p>
                  )}
                </div>
                <div className="flex items-center gap-1 self-end sm:self-center shrink-0">
                  <button onClick={() => openEdit(ev)} title="Edit" className="p-2 rounded text-stone-500 hover:text-[#880404] hover:bg-red-50 transition-colors">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={() => setDeleting(ev)} title="Delete" className="p-2 rounded text-stone-500 hover:text-red-600 hover:bg-red-50 transition-colors">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 overflow-y-auto py-8 px-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200">
              <h2 className="font-semibold text-stone-800">{editing ? 'Edit Event' : 'Add New Event'}</h2>
              <button onClick={() => setModalOpen(false)} className="text-stone-400 hover:text-stone-700"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4">
              {formError && (
                <div className="flex items-center gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {formError}
                </div>
              )}

              <div>
                <label className={labelCls}>Event Title <span className="text-red-500">*</span></label>
                <input type="text" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="e.g. National Epigraphy Exhibition 2026" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Date <span className="text-red-500">*</span></label>
                  <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Time (Optional)</label>
                  <input type="text" maxLength={60} value={time} onChange={(e) => setTime(e.target.value)} className={inputCls} placeholder="e.g. 9:00 AM – 4:00 PM" />
                </div>
              </div>

              <div>
                <label className={labelCls}>Location</label>
                <input type="text" maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} className={inputCls} placeholder="e.g. National Museum Auditorium, Colombo" />
              </div>

              <div>
                <label className={labelCls}>Event Photo (Upload from PC)</label>
                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
                {previewUrl ? (
                  <div className="border border-stone-200 rounded-lg p-3 space-y-2 bg-stone-50">
                    <img src={previewUrl} alt="Event preview" className="h-36 w-full object-cover rounded border border-stone-200 bg-white" />
                    <div className="flex items-center justify-end gap-2">
                      <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-stone-300 rounded bg-white hover:bg-stone-50 text-stone-700 font-medium">
                        <Upload className="w-3.5 h-3.5" />Change Photo
                      </button>
                      <button
                        type="button"
                        onClick={() => { setImageFile(null); setRemoveImage(true); }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-red-200 rounded bg-white hover:bg-red-50 text-red-600 font-medium"
                      >
                        <Trash2 className="w-3.5 h-3.5" />Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="w-full flex flex-col items-center justify-center gap-1.5 px-4 py-5 border-2 border-dashed border-stone-300 rounded-lg bg-stone-50/70 hover:border-[#880404] hover:bg-red-50/30 transition-colors"
                  >
                    <Upload className="w-5 h-5 text-[#880404]" />
                    <span className="text-sm font-medium text-stone-700">Click to upload event photo from PC</span>
                    <span className="text-xs text-stone-400">JPG, PNG, WebP · max 10 MB</span>
                  </button>
                )}
              </div>

              <div>
                <label className={labelCls}>Description</label>
                <textarea rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} placeholder="Brief details about the event…" />
              </div>

              <label className="flex items-center gap-2 text-sm text-stone-700 cursor-pointer select-none">
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="rounded" />
                Show this event on the public website
              </label>

              <div className="flex justify-end gap-3 pt-3 border-t border-stone-100">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm border border-stone-300 rounded hover:bg-stone-50 text-stone-600">
                  Cancel
                </button>
                <button type="submit" disabled={busy} className="px-5 py-2 text-sm bg-[#880404] text-white rounded hover:bg-[#650202] disabled:opacity-60 font-medium">
                  {busy ? 'Saving…' : editing ? 'Save Changes' : 'Create Event'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Modal */}
      {deleting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6">
            <h2 className="font-semibold text-stone-800 mb-2">Delete Event</h2>
            <p className="text-sm text-stone-600 mb-5">
              Delete <span className="font-medium">"{deleting.title}"</span>? This cannot be undone.
            </p>
            <div className="flex justify-end gap-3">
              <button onClick={() => setDeleting(null)} className="px-4 py-2 text-sm border border-stone-300 rounded hover:bg-stone-50 text-stone-600">Cancel</button>
              <button onClick={handleDelete} disabled={busy} className="px-4 py-2 text-sm bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-60 font-medium">
                {busy ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
