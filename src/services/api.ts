import axios from 'axios';

export interface SiteContentData { values: Record<string, string>; revision: number; updatedAt?: string | null }
export const fetchSiteContent = async (): Promise<SiteContentData> => (await api.get('/site-content')).data;
export const saveSiteContent = async (data: SiteContentData): Promise<SiteContentData> => (await api.put('/admin/site-content', data)).data;
export const uploadSiteVideo = async (
  file: File,
  onProgress?: (percent: number) => void
): Promise<{ videoUrl: string; message: string }> => {
  const formData = new FormData();
  formData.append('video', file);
  const { data } = await api.post<{ videoUrl: string; message: string }>(
    '/admin/site-content/upload-video',
    formData,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (event) => {
        if (onProgress && event.total) {
          onProgress(Math.round((event.loaded * 100) / event.total));
        }
      },
    }
  );
  return data;
};

const api = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('adminToken');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(response => response, error => {
  if (error.response?.status === 401 || error.response?.data?.code === 'ACCOUNT_SUSPENDED') {
    if (!['/auth/login', '/auth/register', '/auth/forgot-password', '/auth/reset-password'].includes(error.config?.url)) window.dispatchEvent(new Event('sellipi:unauthorized'));
  }
  return Promise.reject(error);
});

// ---- Types ----
export interface InscriptionLocation {
  name: string;
  district: string;
  province: string;
  coordinates: { lat: number | null; lng: number | null };
}

export interface Inscription {
  _id: string;
  title: string;
  description: string;
  inscriptionNumber: string;
  publication: string;
  language: string;
  imageUrl: string;
  imageProcessedUrl: string;
  location: InscriptionLocation;
  historicalPeriod: string;
  scriptType: string;
  contentRaw: string;
  contentTranslated: string;
  createdAt: string;
  updatedAt: string;
}

export type InscriptionFormData = Omit<Inscription, '_id' | 'createdAt' | 'updatedAt' | 'imageProcessedUrl'>;

export interface FilterParams {
  search?: string;
  location?: string;
  historicalPeriod?: string;
  scriptType?: string;
  publication?: string;
  language?: string;
  inscriptionNumber?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedResponse {
  inscriptions: Inscription[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    pages: number;
  };
}

export interface FilterOptions {
  locations: string[];
  periods: string[];
  scripts: string[];
  publications: string[];
  languages: string[];
}

export interface PublicStats {
  inscriptions: number;
  sites: number;
  scripts: number;
  languages: number;
}

export type OcrEngineMode = 'auto' | 'brahmi' | 'tesseract';

export interface BrahmiGlyphCandidate {
  index: number;
  sinhala: string;
  phonetic: string;
  folder: string;
  confidence: number;
}

export interface BrahmiGlyphPrediction {
  sinhala: string;
  phonetic: string;
  folder: string;
  confidence: number;
  top3: BrahmiGlyphCandidate[];
  bbox: { x: number; y: number; width: number; height: number };
}

export interface OcrResult {
  text: string;
  confidence: number;
  ocrEngine?: 'brahmi-onnx' | 'tesseract';
  phoneticText?: string;
  glyphs?: BrahmiGlyphPrediction[];
}

export interface UploadResult {
  imageUrl: string;
  imageProcessedUrl: string;
  message: string;
}

export interface ImageTranslateResult {
  imageUrl: string;
  imageProcessedUrl: string;
  text: string;
  confidence: number;
  ocrEngine?: 'brahmi-onnx' | 'tesseract';
  phoneticText?: string;
  glyphs?: BrahmiGlyphPrediction[];
  translation: string;
  translationError: string;
}

// Extracts the human-readable message the API returns in `{ message }`,
// falling back to the axios/network error text.
export const getApiErrorMessage = (err: unknown, fallback = 'Something went wrong'): string => {
  if (axios.isAxiosError(err)) {
    return err.response?.data?.message ?? err.message ?? fallback;
  }
  return err instanceof Error ? err.message : fallback;
};

// ---- API Calls ----
export const fetchInscriptions = async (params: FilterParams = {}): Promise<PaginatedResponse> => {
  const { data } = await api.get<PaginatedResponse>('/inscriptions', { params });
  return data;
};

export const fetchInscriptionById = async (id: string): Promise<Inscription> => {
  const { data } = await api.get<Inscription>(`/inscriptions/${id}`);
  return data;
};

export const createInscription = async (payload: InscriptionFormData): Promise<Inscription> => {
  const { data } = await api.post<Inscription>('/inscriptions', payload);
  return data;
};

export const updateInscription = async (id: string, payload: InscriptionFormData): Promise<Inscription> => {
  const { data } = await api.put<Inscription>(`/inscriptions/${id}`, payload);
  return data;
};

export const deleteInscription = async (id: string): Promise<{ message: string; id: string }> => {
  const { data } = await api.delete(`/inscriptions/${id}`);
  return data;
};

export const fetchFilterOptions = async (): Promise<FilterOptions> => {
  const { data } = await api.get<FilterOptions>('/inscriptions/filters');
  return data;
};

export const fetchPublicStats = async (): Promise<PublicStats> => {
  const { data } = await api.get<PublicStats>('/inscriptions/stats');
  return data;
};

export const uploadInscriptionImage = async (id: string, file: File): Promise<UploadResult> => {
  const formData = new FormData();
  formData.append('image', file);
  const { data } = await api.post<UploadResult>(`/inscriptions/${id}/upload-image`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
};

export const runOcr = async (id: string, ocrEngine?: OcrEngineMode): Promise<OcrResult> => {
  const { data } = await api.post<OcrResult>(`/inscriptions/${id}/ocr`, ocrEngine ? { ocrEngine } : {});
  return data;
};

export const translateInscription = async (id: string, text?: string): Promise<{ translation: string }> => {
  const { data } = await api.post<{ translation: string }>(`/inscriptions/${id}/translate`, text ? { text } : {});
  return data;
};

// Public one-shot pipeline: upload an image and get back OCR text + translation.
// No auth, no saved inscription required.
export const translateImageFile = async (
  file: File,
  scriptType?: string,
  ocrEngine?: OcrEngineMode,
  skipTranslation = false
): Promise<ImageTranslateResult> => {
  const formData = new FormData();
  formData.append('image', file);
  if (scriptType) formData.append('scriptType', scriptType);
  if (ocrEngine) formData.append('ocrEngine', ocrEngine);
  if (skipTranslation) formData.append('skipTranslation', 'true');
  const { data } = await api.post<ImageTranslateResult>('/tools/translate-image', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
};

export const translateDetectedText = async (
  text: string,
  scriptType?: string
): Promise<{ translation: string }> => {
  const { data } = await api.post<{ translation: string }>('/tools/translate-text', {
    text,
    scriptType: scriptType || '',
  });
  return data;
};

export const translateBatchTexts = async (
  texts: string[],
  targetLang: 'si' | 'en' = 'si'
): Promise<Record<string, string>> => {
  const { data } = await api.post<{ translations: Record<string, string> }>('/tools/translate-batch', {
    texts,
    targetLang,
  });
  return data.translations || {};
};

// ---- Auth ----
export type UserRole = 'user' | 'academic' | 'admin';
export interface SessionUser {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  status: 'active' | 'suspended';
  institution: string;
  createdAt?: string;
}
export interface AuthResponse { token: string; user: SessionUser; }

export const loginAdmin = async (email: string, password: string): Promise<AuthResponse> => {
  const { data } = await api.post<AuthResponse>('/auth/login', { email, password });
  return data;
};

export const registerAdmin = async (
  username: string,
  email: string,
  password: string,
  role: 'user' | 'academic' = 'user',
  institution = ''
): Promise<AuthResponse> => {
  const { data } = await api.post<AuthResponse>('/auth/register', { username, email, password, role, institution });
  return data;
};

export async function fetchCurrentUser(): Promise<SessionUser> {
  const { data } = await api.get<SessionUser>('/auth/me');
  return data;
}

export async function requestPasswordReset(email: string): Promise<{ message: string; devResetCode?: string }> {
  const { data } = await api.post<{ message: string; devResetCode?: string }>('/auth/forgot-password', { email });
  return data;
}

export async function confirmPasswordReset(email: string, code: string, newPassword: string): Promise<{ message: string }> {
  const { data } = await api.post<{ message: string }>('/auth/reset-password', { email, code, newPassword });
  return data;
}

export interface PageInfo { total: number; page: number; limit: number; pages: number; }
export type NoteStatus = 'pending' | 'approved' | 'rejected';
export interface PublicNote {
  _id: string;
  text: string;
  authorName: string;
  authorInstitution: string;
  createdAt: string;
  reviewedAt: string | null;
}
export interface ReviewNote extends PublicNote {
  status: NoteStatus;
  inscription: { _id: string; title: string } | null;
  author?: { _id: string; username: string; email: string; institution?: string; role?: UserRole; status?: string } | null;
  reviewedBy?: { _id: string; username: string } | null;
  moderationReason: string;
}
export interface NotesResponse<T> { notes: T[]; pagination: PageInfo; }
export async function fetchPublicNotes(id: string, page = 1): Promise<NotesResponse<PublicNote>> {
  const { data } = await api.get<NotesResponse<PublicNote>>(`/inscriptions/${id}/notes`, { params: { page, limit: 20 } }); return data;
}
export async function submitAcademicNote(id: string, text: string): Promise<{ message: string }> {
  const { data } = await api.post<{ message: string }>(`/inscriptions/${id}/notes`, { text }); return data;
}
export async function fetchMyNotes(page = 1): Promise<NotesResponse<ReviewNote>> {
  const { data } = await api.get<NotesResponse<ReviewNote>>('/notes/mine', { params: { page, limit: 20 } }); return data;
}
export interface AdminStats { users: number; academics: number; administrators: number; normalUsers: number; suspended: number; inscriptions: number; pending: number; approved: number; rejected: number; }
export async function fetchAdminStats(): Promise<AdminStats> {
  const { data } = await api.get<AdminStats>('/admin/stats'); return data;
}
export async function fetchUsers(params: { page: number; search: string; role: string; status: string }): Promise<{ users: SessionUser[]; pagination: PageInfo }> {
  const { data } = await api.get<{ users: SessionUser[]; pagination: PageInfo }>('/admin/users', { params: { ...params, limit: 20 } }); return data;
}
export async function updateUserAccess(id: string, changes: { role?: 'user' | 'academic'; status?: 'active' | 'suspended'; username?: string; email?: string; institution?: string }): Promise<{ user: SessionUser }> {
  const { data } = await api.patch<{ user: SessionUser }>(`/admin/users/${id}`, changes); return data;
}
export async function fetchReviewNotes(status: NoteStatus, page = 1): Promise<NotesResponse<ReviewNote>> {
  const { data } = await api.get<NotesResponse<ReviewNote>>('/admin/notes', { params: { status, page, limit: 20 } }); return data;
}
export async function reviewAcademicNote(id: string, status: 'approved' | 'rejected', expectedStatus: NoteStatus, moderationReason: string): Promise<{ message: string }> {
  const { data } = await api.patch<{ message: string }>(`/admin/notes/${id}`, { status, expectedStatus, moderationReason }); return data;
}

// ---- Events, Notices & Partners ----

export interface SiteEvent {
  _id: string;
  title: string;
  date: string;
  time: string;
  location: string;
  description: string;
  imageUrl: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type NoticeCategory = 'Special Notice' | 'Announcement' | 'Urgent' | 'General';

export interface SiteNotice {
  _id: string;
  title: string;
  content: string;
  category: NoticeCategory;
  date: string;
  isPinned: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SitePartner {
  _id: string;
  name: string;
  imageUrl: string;
  order: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export async function fetchPublicEvents(): Promise<SiteEvent[]> {
  const { data } = await api.get<{ events: SiteEvent[] }>('/community/events');
  return data.events;
}

export async function fetchPublicNotices(): Promise<SiteNotice[]> {
  const { data } = await api.get<{ notices: SiteNotice[] }>('/community/notices');
  return data.notices;
}

export async function fetchPublicPartners(): Promise<SitePartner[]> {
  const { data } = await api.get<{ partners: SitePartner[] }>('/community/partners');
  return data.partners;
}

export async function fetchAdminEvents(): Promise<SiteEvent[]> {
  const { data } = await api.get<{ events: SiteEvent[] }>('/admin/events');
  return data.events;
}

export async function createAdminEvent(payload: {
  title: string;
  date: string;
  time: string;
  location: string;
  description: string;
  isActive: boolean;
  imageFile?: File | null;
}): Promise<SiteEvent> {
  const formData = new FormData();
  formData.append('title', payload.title);
  formData.append('date', payload.date);
  formData.append('time', payload.time);
  formData.append('location', payload.location);
  formData.append('description', payload.description);
  formData.append('isActive', String(payload.isActive));
  if (payload.imageFile) formData.append('image', payload.imageFile);
  const { data } = await api.post<{ event: SiteEvent }>('/admin/events', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data.event;
}

export async function updateAdminEvent(
  id: string,
  payload: {
    title: string;
    date: string;
    time: string;
    location: string;
    description: string;
    isActive: boolean;
    imageFile?: File | null;
    removeImage?: boolean;
  }
): Promise<SiteEvent> {
  const formData = new FormData();
  formData.append('title', payload.title);
  formData.append('date', payload.date);
  formData.append('time', payload.time);
  formData.append('location', payload.location);
  formData.append('description', payload.description);
  formData.append('isActive', String(payload.isActive));
  if (payload.removeImage) formData.append('removeImage', 'true');
  if (payload.imageFile) formData.append('image', payload.imageFile);
  const { data } = await api.put<{ event: SiteEvent }>(`/admin/events/${id}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data.event;
}

export async function deleteAdminEvent(id: string): Promise<void> {
  await api.delete(`/admin/events/${id}`);
}

export async function fetchAdminNotices(): Promise<SiteNotice[]> {
  const { data } = await api.get<{ notices: SiteNotice[] }>('/admin/notices');
  return data.notices;
}

export async function createAdminNotice(payload: {
  title: string;
  content: string;
  category: NoticeCategory;
  date: string;
  isPinned: boolean;
  isActive: boolean;
}): Promise<SiteNotice> {
  const { data } = await api.post<{ notice: SiteNotice }>('/admin/notices', payload);
  return data.notice;
}

export async function updateAdminNotice(
  id: string,
  payload: {
    title: string;
    content: string;
    category: NoticeCategory;
    date: string;
    isPinned: boolean;
    isActive: boolean;
  }
): Promise<SiteNotice> {
  const { data } = await api.put<{ notice: SiteNotice }>(`/admin/notices/${id}`, payload);
  return data.notice;
}

export async function deleteAdminNotice(id: string): Promise<void> {
  await api.delete(`/admin/notices/${id}`);
}

export async function fetchAdminPartners(): Promise<SitePartner[]> {
  const { data } = await api.get<{ partners: SitePartner[] }>('/admin/partners');
  return data.partners;
}

export async function createAdminPartner(payload: {
  name: string;
  order: number;
  isActive: boolean;
  imageFile: File;
}): Promise<SitePartner> {
  const formData = new FormData();
  formData.append('name', payload.name);
  formData.append('order', String(payload.order));
  formData.append('isActive', String(payload.isActive));
  formData.append('image', payload.imageFile);
  const { data } = await api.post<{ partner: SitePartner }>('/admin/partners', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data.partner;
}

export async function updateAdminPartner(
  id: string,
  payload: {
    name: string;
    order: number;
    isActive: boolean;
    imageFile?: File | null;
  }
): Promise<SitePartner> {
  const formData = new FormData();
  formData.append('name', payload.name);
  formData.append('order', String(payload.order));
  formData.append('isActive', String(payload.isActive));
  if (payload.imageFile) formData.append('image', payload.imageFile);
  const { data } = await api.put<{ partner: SitePartner }>(`/admin/partners/${id}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data.partner;
}

export async function deleteAdminPartner(id: string): Promise<void> {
  await api.delete(`/admin/partners/${id}`);
}
