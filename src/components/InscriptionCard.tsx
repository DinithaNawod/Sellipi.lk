import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MoreVertical, ImageOff, Bookmark } from 'lucide-react';
import type { Inscription } from '../services/api';
import { formatLocation } from '../utils/formatters';
import { useSiteContent } from '../context/SiteContentContext';
import { readStored, writeStored } from '../utils/browserStorage';
export default function InscriptionCard({ inscription, tr }: { inscription: Inscription; tr?: (text?: string | null) => string }) {
  const { t } = useSiteContent();
  const dyn = tr ?? ((text?: string | null) => text ?? '');
  const [menuOpen, setMenuOpen] = useState(false);
  const [saved, setSaved] = useState(() => readStored<string[]>('sellipi-bookmarks', []).includes(inscription._id));
  const [imageFailed, setImageFailed] = useState(false);
  const [message, setMessage] = useState('');
  function bookmark() {
    const existing = readStored<string[]>('sellipi-bookmarks', []);
    const next = existing.includes(inscription._id) ? existing.filter(id => id !== inscription._id) : [...existing, inscription._id];
    if (writeStored('sellipi-bookmarks', next)) setSaved(next.includes(inscription._id));
    else setMessage('Bookmarks could not be saved in this browser.');
    setMenuOpen(false);
  }
  return <article className="inscription-row"><Link className="inscription-thumbnail" to={`/inscription/${inscription._id}`} aria-label={`View ${inscription.title}`}>{inscription.imageUrl && !imageFailed ? <img src={inscription.imageUrl} alt={inscription.title} onError={() => setImageFailed(true)} /> : <span className="image-placeholder"><ImageOff />{t("No image available")}</span>}</Link><div className="inscription-summary"><p><strong>{t("Inscription Name:")}</strong> {dyn(inscription.title)}</p>{inscription.inscriptionNumber && <p><strong>{t("Inscription Number:")}</strong> {inscription.inscriptionNumber}</p>}{inscription.publication && <p><strong>{t("Publication:")}</strong> {dyn(inscription.publication)}</p>}<p><strong>{t("Site:")}</strong> {dyn(formatLocation(inscription.location))}</p><p><strong>{t("Period:")}</strong> {inscription.historicalPeriod ? dyn(inscription.historicalPeriod) : t('Not recorded')}</p><p><strong>{t("Language:")}</strong> {inscription.language ? dyn(inscription.language) : t('Not recorded')}</p><p><strong>{t("Script:")}</strong> {inscription.scriptType ? dyn(inscription.scriptType) : t('Not recorded')}</p></div><div className="inscription-actions"><button className="icon-button" aria-label={`More options for ${inscription.title}`} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><MoreVertical /></button>{menuOpen && <button className="row-menu" onClick={bookmark}><Bookmark />{saved ? t('Remove bookmark') : t('Bookmark')}</button>}<Link className="primary-button" to={`/inscription/${inscription._id}`}>{t("View Information >>")}</Link></div>{message && <p role="status">{message}</p>}</article>;
}
