import { useEffect, useMemo, useRef, useState } from 'react';
import { Handshake, Plus, Pencil, Trash2, Upload, Loader2, AlertCircle, X } from 'lucide-react';
import {
  fetchAdminPartners,
  createAdminPartner,
  updateAdminPartner,
  deleteAdminPartner,
  getApiErrorMessage,
  type SitePartner,
} from '../services/api';

const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const ACCEPTED_EXTS = /\.(jpe?g|png|webp|gif|svg|bmp)$/i;

export default function AdminPartners() {
  const [partners, setPartners] = useState<SitePartner[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SitePartner | null>(null);
  const [deleting, setDeleting] = useState<SitePartner | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const [name, setName] = useState('');
  const [order, setOrder] = useState(0);
  const [isActive, setIsActive] = useState(true);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [existingImageUrl, setExistingImageUrl] = useState('');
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
      setPartners(await fetchAdminPartners());
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load partners.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setOrder(partners.length + 1);
    setIsActive(true);
    setImageFile(null);
    setExistingImageUrl('');
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (partner: SitePartner) => {
    setEditing(partner);
    setName(partner.name);
    setOrder(partner.order ?? 0);
    setIsActive(partner.isActive);
    setImageFile(null);
    setExistingImageUrl(partner.imageUrl);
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
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing && !imageFile) {
      setFormError('Please upload a partner photo from your PC.');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      if (editing) {
        await updateAdminPartner(editing._id, { name, order, isActive, imageFile });
      } else {
        await createAdminPartner({ name, order, isActive, imageFile: imageFile! });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setFormError(getApiErrorMessage(err, 'Failed to save partner.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteAdminPartner(deleting._id);
      setDeleting(null);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to delete partner.'));
    } finally {
      setBusy(false);
    }
  };

  const previewUrl = localPreview || existingImageUrl;
  const inputCls = 'w-full px-3 py-2 text-sm border border-stone-300 rounded focus:outline-none focus:ring-2 focus:ring-amber-500/50 focus:border-amber-500 bg-white';
  const labelCls = 'block text-xs font-medium text-stone-500 uppercase tracking-wider mb-1';

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <p className="admin-eyebrow">COLLABORATIONS</p>
          <h1 className="text-2xl font-semibold text-stone-800 flex items-center gap-2 mt-1">
            <Handshake className="w-6 h-6 text-[#880404]" />
            Our Partners
          </h1>
          <p className="text-stone-500 text-sm mt-1">
            Manage partner names and photos shown in the auto-scrolling strip on the Home page ({partners.length} total).
          </p>
        </div>
        <button
          onClick={openCreate}
          className="flex items-center gap-2 px-4 py-2 bg-[#880404] text-white text-sm font-medium rounded hover:bg-[#650202] transition-colors shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Add Partner
        </button>
      </div>

      {error && (
        <div className="mb-4 flex items-center gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-stone-200 rounded-xl flex items-center justify-center py-20 text-stone-400">
          <Loader2 className="w-6 h-6 animate-spin mr-2" />
          Loading partners…
        </div>
      ) : partners.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-xl flex flex-col items-center justify-center py-20 text-stone-400">
          <Handshake className="w-8 h-8 mb-2 opacity-60" />
          <p className="text-sm">No partners added yet.</p>
          <button onClick={openCreate} className="mt-3 text-sm text-[#880404] underline hover:no-underline">
            Add your first partner
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {partners.map((partner) => (
            <div key={partner._id} className="bg-white border border-stone-200 rounded-xl p-4 shadow-xs flex flex-col items-center text-center">
              <div className="w-full h-28 flex items-center justify-center bg-stone-50 rounded-lg border border-stone-100 p-3 mb-3">
                <img src={partner.imageUrl} alt={partner.name} className="max-h-full max-w-full object-contain" />
              </div>
              <h2 className="font-semibold text-stone-800 text-sm line-clamp-2 min-h-[2.5rem] flex items-center">
                {partner.name}
              </h2>
              <div className="flex items-center justify-between w-full mt-3 pt-3 border-t border-stone-100">
                <span className={`status-badge ${partner.isActive ? 'active' : 'suspended'}`}>
                  {partner.isActive ? 'Visible' : 'Hidden'}
                </span>
                <div className="flex items-center gap-1">
                  <button onClick={() => openEdit(partner)} title="Edit" className="p-1.5 rounded text-stone-500 hover:text-[#880404] hover:bg-red-50 transition-colors">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={() => setDeleting(partner)} title="Delete" className="p-1.5 rounded text-stone-500 hover:text-red-600 hover:bg-red-50 transition-colors">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 overflow-y-auto py-8 px-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md">
            <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200">
              <h2 className="font-semibold text-stone-800">{editing ? 'Edit Partner' : 'Add New Partner'}</h2>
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
                <label className={labelCls}>Partner Name <span className="text-red-500">*</span></label>
                <input type="text" required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Department of Archaeology" />
              </div>

              <div>
                <label className={labelCls}>Partner Photo / Logo <span className="text-red-500">*</span></label>
                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
                {previewUrl ? (
                  <div className="border border-stone-200 rounded-lg p-3 space-y-2 bg-stone-50">
                    <div className="h-32 w-full flex items-center justify-center bg-white rounded border border-stone-200 p-2">
                      <img src={previewUrl} alt="Partner preview" className="max-h-full max-w-full object-contain" />
                    </div>
                    <div className="flex justify-end">
                      <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-stone-300 rounded bg-white hover:bg-stone-50 text-stone-700 font-medium">
                        <Upload className="w-3.5 h-3.5" />Change Photo
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="w-full flex flex-col items-center justify-center gap-1.5 px-4 py-6 border-2 border-dashed border-stone-300 rounded-lg bg-stone-50/70 hover:border-[#880404] hover:bg-red-50/30 transition-colors"
                  >
                    <Upload className="w-5 h-5 text-[#880404]" />
                    <span className="text-sm font-medium text-stone-700">Click to upload partner photo from PC</span>
                    <span className="text-xs text-stone-400">PNG, JPG, WebP, SVG · max 10 MB</span>
                  </button>
                )}
              </div>

              <div>
                <label className={labelCls}>Display Order</label>
                <input type="number" min={0} value={order} onChange={(e) => setOrder(Number(e.target.value) || 0)} className={inputCls} />
              </div>

              <label className="flex items-center gap-2 text-sm text-stone-700 cursor-pointer select-none">
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="rounded" />
                Show this partner on the Home page
              </label>

              <div className="flex justify-end gap-3 pt-3 border-t border-stone-100">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm border border-stone-300 rounded hover:bg-stone-50 text-stone-600">Cancel</button>
                <button type="submit" disabled={busy} className="px-5 py-2 text-sm bg-[#880404] text-white rounded hover:bg-[#650202] disabled:opacity-60 font-medium">
                  {busy ? 'Saving…' : editing ? 'Save Changes' : 'Add Partner'}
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
            <h2 className="font-semibold text-stone-800 mb-2">Delete Partner</h2>
            <p className="text-sm text-stone-600 mb-5">
              Remove <span className="font-medium">"{deleting.name}"</span> from Our Partners?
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
