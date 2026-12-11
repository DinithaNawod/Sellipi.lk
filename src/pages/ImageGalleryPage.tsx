import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Images, Video, Search, X, ChevronLeft, ChevronRight, MapPin, ExternalLink, Loader2 } from 'lucide-react';
import { useSiteContent } from '../context/SiteContentContext';
import PageHero from '../components/PageHero';
import { fetchInscriptions } from '../services/api';
import type { Inscription } from '../services/api';
import { formatLocation } from '../utils/formatters';
import banner from '../assets/reference/services-banner.jpg';
import gal from '../assets/reference/gal-vihara.jpg';
import dambulla from '../assets/reference/dambulla.jpg';
import yapahuwa from '../assets/reference/yapahuwa.jpg';
import avukana from '../assets/reference/avukana.jpg';
import sigiriya from '../assets/reference/sigiriya.jpg';
import ruwanwelisaya from '../assets/reference/ruwanwelisaya.jpg';

interface GalleryItem {
  id: string;
  src: string;
  title: string;
  subtitle: string;
  category: 'heritage' | 'inscriptions';
  tag?: string;
  inscriptionId?: string;
}

export default function ImageGalleryPage() {
  const { t, image } = useSiteContent();
  const [inscriptions, setInscriptions] = useState<Inscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<'all' | 'heritage' | 'inscriptions'>('all');
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  useEffect(() => {
    fetchInscriptions({ limit: 120 })
      .then((res) => setInscriptions(res.inscriptions || []))
      .catch(() => setInscriptions([]))
      .finally(() => setLoading(false));
  }, []);

  const heritageItems: GalleryItem[] = useMemo(
    () => [
      { id: 'h-gal', src: image('image_services_gal', gal), title: 'Gal Vihara', subtitle: 'Polonnaruwa — Rock-cut Buddha statues & medieval Sinhala inscriptions', category: 'heritage', tag: 'Heritage Site' },
      { id: 'h-dambulla', src: image('image_services_dambulla', dambulla), title: 'Dambulla Cave Temple', subtitle: 'Matale — Early Brahmi drip-ledge cave inscriptions', category: 'heritage', tag: 'Heritage Site' },
      { id: 'h-yapahuwa', src: image('image_services_yapahuwa', yapahuwa), title: 'Yapahuwa Rock', subtitle: 'Kurunegala — Ancient fortress & medieval epigraphy', category: 'heritage', tag: 'Heritage Site' },
      { id: 'h-avukana', src: image('image_services_avukana', avukana), title: 'Avukana Buddha statue', subtitle: 'Anuradhapura — Monumental granite sculpture & royal patronage', category: 'heritage', tag: 'Heritage Site' },
      { id: 'h-sigiriya', src: image('image_services_sigiriya', sigiriya), title: 'Sigiriya Rock', subtitle: 'Matale — Mirror Wall Sinhala graffiti & Brahmi cave inscriptions', category: 'heritage', tag: 'Heritage Site' },
      { id: 'h-ruwanwelisaya', src: image('image_services_ruwanwelisaya', ruwanwelisaya), title: 'Ruwanwelisaya Stupa', subtitle: 'Anuradhapura — Ancient sacred precinct & slab inscriptions', category: 'heritage', tag: 'Heritage Site' },
    ],
    [image]
  );

  const inscriptionItems: GalleryItem[] = useMemo(
    () =>
      inscriptions
        .filter((ins) => Boolean(ins.imageUrl?.trim()))
        .map((ins) => ({
          id: `ins-${ins._id}`,
          src: ins.imageUrl,
          title: ins.title,
          subtitle: [formatLocation(ins.location), ins.historicalPeriod].filter(Boolean).join(' · '),
          category: 'inscriptions' as const,
          tag: ins.scriptType || 'Inscription',
          inscriptionId: ins._id,
        })),
    [inscriptions]
  );

  const allItems = useMemo(() => [...heritageItems, ...inscriptionItems], [heritageItems, inscriptionItems]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allItems.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        (item.tag || '').toLowerCase().includes(q)
      );
    });
  }, [allItems, category, query]);

  useEffect(() => {
    if (activeIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveIndex(null);
      else if (e.key === 'ArrowRight') setActiveIndex((i) => (i === null ? null : (i + 1) % filtered.length));
      else if (e.key === 'ArrowLeft') setActiveIndex((i) => (i === null ? null : (i - 1 + filtered.length) % filtered.length));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex, filtered.length]);

  const activeItem = activeIndex !== null ? filtered[activeIndex] ?? null : null;

  return (
    <main className="gallery-page">
      <PageHero title={t('Image Gallery')} image={image('image_services_banner', banner)} />

      <div className="gallery-content content-width">
        <div className="gallery-top-bar">
          <div className="gallery-switcher" role="navigation" aria-label="Gallery sections">
            <Link to="/gallery/images" className="gallery-switch-btn active">
              <Images />{t('Image Gallery')}
            </Link>
            <Link to="/gallery/videos" className="gallery-switch-btn">
              <Video />{t('Video Gallery')}
            </Link>
          </div>

          <div className="gallery-search-box">
            <Search />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Search photos by site, title, or script…')}
              aria-label={t('Search photos by site, title, or script…')}
            />
          </div>
        </div>

        <div className="gallery-filter-pills" role="tablist">
          <button
            type="button"
            className={`gallery-pill ${category === 'all' ? 'active' : ''}`}
            onClick={() => setCategory('all')}
          >
            {t('All Photos')} ({allItems.length})
          </button>
          <button
            type="button"
            className={`gallery-pill ${category === 'heritage' ? 'active' : ''}`}
            onClick={() => setCategory('heritage')}
          >
            {t('Heritage Sites')} ({heritageItems.length})
          </button>
          <button
            type="button"
            className={`gallery-pill ${category === 'inscriptions' ? 'active' : ''}`}
            onClick={() => setCategory('inscriptions')}
          >
            {t('Inscription Photos')} ({inscriptionItems.length})
          </button>
        </div>

        {loading && inscriptionItems.length === 0 && (
          <p className="gallery-status">
            <Loader2 className="animate-spin" />{t('Loading archive photos…')}
          </p>
        )}

        {filtered.length === 0 ? (
          <div className="gallery-empty">
            <Images />
            <p>{t('No matching photos found.')}</p>
          </div>
        ) : (
          <div className="gallery-photo-grid">
            {filtered.map((item, idx) => (
              <article key={item.id} className="gallery-photo-card">
                <button
                  type="button"
                  className="gallery-photo-thumb"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`View ${item.title}`}
                >
                  <img src={item.src} alt={item.title} loading="lazy" />
                  {item.tag && <span className="gallery-card-tag">{t(item.tag)}</span>}
                </button>
                <div className="gallery-photo-meta">
                  <h3>{t(item.title)}</h3>
                  {item.subtitle && (
                    <p><MapPin /><span>{item.subtitle}</span></p>
                  )}
                  {item.inscriptionId && (
                    <Link to={`/inscription/${item.inscriptionId}`} className="gallery-detail-link">
                      {t('View Inscription')} <ExternalLink />
                    </Link>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {activeItem && (
        <div className="gallery-lightbox" role="dialog" aria-modal="true" onClick={() => setActiveIndex(null)}>
          <div className="gallery-lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="gallery-lightbox-close"
              onClick={() => setActiveIndex(null)}
              aria-label="Close"
            >
              <X />
            </button>
            {filtered.length > 1 && (
              <>
                <button
                  type="button"
                  className="gallery-lightbox-nav prev"
                  onClick={() => setActiveIndex((i) => (i === null ? null : (i - 1 + filtered.length) % filtered.length))}
                  aria-label="Previous photo"
                >
                  <ChevronLeft />
                </button>
                <button
                  type="button"
                  className="gallery-lightbox-nav next"
                  onClick={() => setActiveIndex((i) => (i === null ? null : (i + 1) % filtered.length))}
                  aria-label="Next photo"
                >
                  <ChevronRight />
                </button>
              </>
            )}
            <img src={activeItem.src} alt={activeItem.title} />
            <div className="gallery-lightbox-caption">
              <div>
                <h3>{t(activeItem.title)}</h3>
                {activeItem.subtitle && <p>{activeItem.subtitle}</p>}
              </div>
              {activeItem.inscriptionId && (
                <Link to={`/inscription/${activeItem.inscriptionId}`} className="primary-button" onClick={() => setActiveIndex(null)}>
                  {t('View Inscription')}
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
