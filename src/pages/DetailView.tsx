import { useState, useEffect, lazy, Suspense } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FileDown, Bookmark, Volume2, VolumeX, Loader2, ImageOff, Image, ZoomIn, X } from 'lucide-react';
import { fetchInscriptionById, getApiErrorMessage } from '../services/api';
import type { Inscription } from '../services/api';
import { formatLocation } from '../utils/formatters';
import { useTTS } from '../hooks/useTTS';
import { readStored, writeStored } from '../utils/browserStorage';
import { useSiteContent } from '../context/SiteContentContext';
import { useDynamicTranslations } from '../hooks/useDynamicTranslations';
import AcademicNotes from '../components/AcademicNotes';
const InscriptionLocationMap = lazy(() => import('../components/InscriptionLocationMap'));
export default function DetailView() {
  const { t } = useSiteContent();
  const { id } = useParams<{ id: string }>();
  const [record, setRecord] = useState<Inscription | null>(null);
  const [error, setError] = useState('');
  const [processed, setProcessed] = useState(false);
  const [saved, setSaved] = useState(() => readStored<string[]>('sellipi-bookmarks', []).includes(id ?? ''));
  const [message, setMessage] = useState('');
  const [imageFailed, setImageFailed] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const { speak, stop, speaking, supported, error: speechError } = useTTS();
  const tr = useDynamicTranslations(
    record
      ? [
          record.title,
          record.publication,
          formatLocation(record.location),
          record.historicalPeriod,
          record.language,
          record.scriptType,
          record.description,
          record.contentTranslated,
        ]
      : []
  );
  useEffect(() => {
    let active = true;
    if (id) fetchInscriptionById(id).then(value => { if (active) setRecord(value); }).catch(err => { if (active) setError(getApiErrorMessage(err, 'Unable to load inscription.')); });
    return () => { active = false; };
  }, [id]);
  const isSaved = saved;
  function bookmark() {
    const existing = readStored<string[]>('sellipi-bookmarks', []);
    const next = existing.includes(id!) ? existing.filter(value => value !== id) : [...existing, id!];
    if (writeStored('sellipi-bookmarks', next)) { setSaved(next.includes(id!)); setMessage(next.includes(id!) ? 'Bookmarked on this device.' : 'Bookmark removed.'); }
    else setMessage('Your browser could not save this bookmark.');
  }
  if (error) return <main className="empty-page"><p role="alert">{error}</p><Link to="/inscriptions" className="primary-button">{t("Back to Archive")}</Link></main>;
  if (!record) return <main className="empty-page"><Loader2 className="animate-spin" /><p>{t("Loading inscriptions…")}</p></main>;
  const metadata = [{ label: t('Publication'), value: record.publication ? tr(record.publication) : t('Not recorded') }, { label: t('Inscription Number'), value: record.inscriptionNumber || record.title.match(/(?:no\.?|number|#)\s*(\d+)/i)?.[1] || t('Not recorded') }, { label: t('Site'), value: tr(formatLocation(record.location)) }, { label: t('Period'), value: record.historicalPeriod ? tr(record.historicalPeriod) : t('Not recorded') }, { label: t('Language'), value: record.language ? tr(record.language) : t('Not recorded') }, { label: t('Script'), value: record.scriptType ? tr(record.scriptType) : t('Not recorded') }];
  const activeImageSrc = record.imageUrl && !imageFailed ? (processed && record.imageProcessedUrl ? record.imageProcessedUrl : record.imageUrl) : '';
  return <main className="detail-page"><div className="breadcrumbs"><div className="wide-content"><Link to="/inscriptions">{t("Digitalize Inscription Database")}</Link><span>›</span>{tr(record.title)}</div></div><article className="detail-content content-width"><div className="detail-toolbar"><button className="icon-button" onClick={() => window.print()} aria-label="Print or save as PDF"><FileDown /></button><button className="icon-button" onClick={bookmark} aria-label={isSaved ? 'Remove bookmark' : 'Bookmark inscription'} aria-pressed={isSaved}><Bookmark fill={isSaved ? 'currentColor' : 'none'} /></button></div><h1>{tr(record.title)}</h1><div className="detail-image">{activeImageSrc ? <img src={activeImageSrc} alt={record.title} onError={() => setImageFailed(true)} /> : <span className="image-placeholder"><ImageOff />{t("No image available")}</span>}{record.imageProcessedUrl && <button className="image-toggle secondary-button" onClick={() => { setProcessed(!processed); setImageFailed(false); }}><Image />{processed ? t('Show Original') : t('Show Enhanced')}</button>}</div><dl className="detail-metadata">{metadata.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>
  <Suspense fallback={<p role="status">Loading site location…</p>}><InscriptionLocationMap record={record} /></Suspense>
  {record.description && <section className="detail-description"><h2>{t("Description")}</h2><p>{tr(record.description)}</p></section>}
  <section className={`detail-text-panel ${activeImageSrc ? 'detail-transliteration' : ''}`}>{activeImageSrc && <button type="button" className="detail-transliteration-thumb" onClick={() => setZoomOpen(true)} title="Click to enlarge inscription image"><img src={activeImageSrc} alt={record.title} /><span><ZoomIn />{t("Inscription Image")}</span></button>}<div className="detail-transliteration-body"><h2>{t("Transliteration")}</h2><p>{record.contentRaw || t('No transcription has been recorded.')}</p></div></section><section className="detail-text-panel detail-translation"><div><h2>{t("Translation")}</h2><p>{record.contentTranslated ? tr(record.contentTranslated) : t('No translation has been recorded.')}</p></div>{record.contentTranslated && <button type="button" disabled={!supported} aria-pressed={speaking} title={!supported ? 'Speech is unavailable in this browser' : speaking ? 'Stop reading' : 'Listen to translation'} aria-label={speaking ? 'Stop reading' : 'Listen to translation'} onClick={() => speaking ? stop() : speak(record.contentTranslated)}>{speaking ? <VolumeX /> : <Volume2 />}</button>}</section>
  {speechError && <p role="alert" className="form-error">{speechError}</p>}{record.contentTranslated && !supported && <p className="form-status">Text-to-speech is unavailable in this browser.</p>}{speaking && <p role="status" className="form-status">Reading the translation aloud. Click the speaker again to stop.</p>}{message && <p role="status" className="form-status">{message}</p>}<AcademicNotes inscriptionId={id!} /></article>
  {zoomOpen && activeImageSrc && <div className="gallery-lightbox" role="dialog" aria-modal="true" onClick={() => setZoomOpen(false)}><div className="gallery-lightbox-inner" onClick={e => e.stopPropagation()}><button type="button" className="gallery-lightbox-close" onClick={() => setZoomOpen(false)} aria-label="Close"><X /></button><img src={activeImageSrc} alt={record.title} /><div className="gallery-lightbox-caption"><div><h3>{tr(record.title)}</h3><p>{record.contentRaw}</p></div></div></div></div>}
  </main>;
}
