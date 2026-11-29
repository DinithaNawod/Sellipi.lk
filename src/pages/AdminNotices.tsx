import { useEffect, useState } from 'react';
import { Megaphone, Plus, Pencil, Trash2, Loader2, AlertCircle, X, Pin, Calendar } from 'lucide-react';
import {
  fetchAdminNotices,
  createAdminNotice,
  updateAdminNotice,
  deleteAdminNotice,
  getApiErrorMessage,
  type SiteNotice,
  type NoticeCategory,
} from '../services/api';
import { formatDate } from '../utils/formatters';

const CATEGORIES: NoticeCategory[] = ['Special Notice', 'Announcement', 'Urgent', 'General'];

const toInputDate = (iso?: string) => {
  if (!iso) return new Date().toISOString().slice(0, 10);
  return new Date(iso).toISOString().slice(0, 10);
};

export default function AdminNotices() {
  const [notices, setNotices] = useState<SiteNotice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SiteNotice | null>(null);
  const [deleting, setDeleting] = useState<SiteNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<NoticeCategory>('Special Notice');
  const [date, setDate] = useState(toInputDate());
  const [isPinned, setIsPinned] = useState(false);
  const [isActive, setIsActive] = useState(true);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setNotices(await fetchAdminNotices());
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load notices.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setContent('');
    setCategory('Special Notice');
    setDate(toInputDate());
    setIsPinned(false);
    setIsActive(true);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (notice: SiteNotice) => {
    setEditing(notice);
    setTitle(notice.title);
    setContent(notice.content);
    setCategory(notice.category || 'Special Notice');
    setDate(toInputDate(notice.date));
    setIsPinned(Boolean(notice.isPinned));
    setIsActive(notice.isActive);
    setFormError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      const payload = { title, content, category, date, isPinned, isActive };
      if (editing) {
        await updateAdminNotice(editing._id, payload);
      } else {
        await createAdminNotice(payload);
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Failed to save notice.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteAdminNotice(deleting._id);
      setDeleting(null);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to delete notice.'));
    } finally {
      setBusy(false);
    }
  };

  const inputCls = 'w-full px-3 py-2 text-sm border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-amber-500/50 focus:border-amber-500 bg-white';
  const labelCls = 'block text-xs font-medium text-stone-500 uppercase tracking-wider mb-1';

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <p className="admin-eyebrow">MEDIA CENTER</p>
          <h1 className="text-2xl font-semibold text-stone-800 flex items-center gap-2 mt-1">
            <Megaphone className="w-6 h-6 text-[#880404]" />
            Notices Management
          </h1>
          <p className="text-stone-500 text-sm mt-1">
            Publish special notices and announcements to the Home page and header notifications ({notices.length} total).
          </p>
        </div>
        <button
          onClick={openCreate}
          className="flex items-center gap-2 px-4 py-2 bg-[#880404] text-white text-sm font-medium rounded hover:bg-[#650202] transition-colors shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Add Notice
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
            Loading notices…
          </div>
        ) : notices.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-stone-400">
            <Megaphone className="w-8 h-8 mb-2 opacity-60" />
            <p className="text-sm">No notices published yet.</p>
            <button onClick={openCreate} className="mt-3 text-sm text-[#880404] underline hover:no-underline">
              Publish your first notice
            </button>
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {notices.map((notice) => (
              <div key={notice._id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-stone-50/70 transition-colors">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {notice.isPinned && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                        <Pin className="w-3 h-3" />Pinned
                      </span>
                    )}
                    <span className={`inline-block text-xs font-medium px-2 py-0.5 rounded-full ${
                      notice.category === 'Urgent' ? 'bg-red-100 text-red-700' : 'bg-stone-100 text-stone-700'
                    }`}>
                      {notice.category}
                    </span>
                    <span className={`status-badge ${notice.isActive ? 'active' : 'suspended'}`}>
                      {notice.isActive ? 'Visible' : 'Hidden'}
                    </span>
                    <span className="text-xs text-stone-400 inline-flex items-center gap-1 ml-auto sm:ml-0">
                      <Calendar className="w-3.5 h-3.5" />
                      {formatDate(notice.date)}
                    </span>
                  </div>
                  <h2 className="font-semibold text-stone-800 text-base mt-1.5">{notice.title}</h2>
                  <p className="text-sm text-stone-600 mt-1 whitespace-pre-wrap">{notice.content}</p>
                </div>
                <div className="flex items-center gap-1 self-end sm:self-start shrink-0">
                  <button onClick={() => openEdit(notice)} title="Edit" className="p-2 rounded text-stone-500 hover:text-[#880404] hover:bg-red-50 transition-colors">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={() => setDeleting(notice)} title="Delete" className="p-2 rounded text-stone-500 hover:text-red-600 hover:bg-red-50 transition-colors">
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
              <h2 className="font-semibold text-stone-800">{editing ? 'Edit Notice' : 'Add New Notice'}</h2>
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
                <label className={labelCls}>Notice Title <span className="text-red-500">*</span></label>
                <input type="text" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="e.g. Call for Academic Contributions" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Category</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value as NoticeCategory)} className={inputCls}>
                    {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Date</label>
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
                </div>
              </div>

              <div>
                <label className={labelCls}>Notice Details <span className="text-red-500">*</span></label>
                <textarea rows={4} required maxLength={3000} value={content} onChange={(e) => setContent(e.target.value)} className={inputCls} placeholder="Write the announcement or special notice here…" />
              </div>

              <div className="flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-sm text-stone-700 cursor-pointer select-none">
                  <input type="checkbox" checked={isPinned} onChange={(e) => setIsPinned(e.target.checked)} className="rounded" />
                  Pin to top
                </label>
                <label className="flex items-center gap-2 text-sm text-stone-700 cursor-pointer select-none">
                  <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="rounded" />
                  Show on public website
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-stone-100">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm border border-stone-300 rounded hover:bg-stone-50 text-stone-600">Cancel</button>
                <button type="submit" disabled={busy} className="px-5 py-2 text-sm bg-[#880404] text-white rounded hover:bg-[#650202] disabled:opacity-60 font-medium">
                  {busy ? 'Saving…' : editing ? 'Save Changes' : 'Publish Notice'}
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
            <h2 className="font-semibold text-stone-800 mb-2">Delete Notice</h2>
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
