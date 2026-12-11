import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Images, Video, Play, X, Film, Clock } from 'lucide-react';
import { useSiteContent } from '../context/SiteContentContext';
import PageHero from '../components/PageHero';
import banner from '../assets/reference/services-banner.jpg';
import gal from '../assets/reference/gal-vihara.jpg';
import dambulla from '../assets/reference/dambulla.jpg';
import sigiriya from '../assets/reference/sigiriya.jpg';
import ruwanwelisaya from '../assets/reference/ruwanwelisaya.jpg';

interface VideoItem {
  id: string;
  title: string;
  description: string;
  category: string;
  duration: string;
  thumbnail: string;
  videoUrl?: string;
  searchQuery?: string;
}

export default function VideoGalleryPage() {
  const { t, value, image } = useSiteContent();
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [activeVideo, setActiveVideo] = useState<VideoItem | null>(null);

  const heroVideoUrl = value('hero_video_url');

  const videos: VideoItem[] = useMemo(() => {
    const list: VideoItem[] = [];

    if (heroVideoUrl) {
      list.push({
        id: 'hero-featured',
        title: 'Sellipi.lk — Sri Lankan Ancient Inscriptions Heritage Reel',
        description: 'Official featured video showcasing Sri Lanka’s ancient stone inscriptions, sacred heritage sites, and digital preservation archive.',
        category: 'Featured',
        duration: 'HD Video',
        thumbnail: image('image_services_sigiriya', sigiriya),
        videoUrl: heroVideoUrl,
      });
    }

    list.push(
      {
        id: 'v-brahmi',
        title: 'Evolution of Brahmi Script in Ancient Sri Lanka',
        description: 'Explore how Early Brahmi rock inscriptions from the 3rd century BCE evolved into Later Brahmi and Medieval Sinhala scripts across ancient monastic caves.',
        category: 'Brahmi Script',
        duration: 'Documentary',
        thumbnail: image('image_services_dambulla', dambulla),
        videoUrl: heroVideoUrl || undefined,
        searchQuery: 'Ancient Sri Lanka Brahmi rock inscriptions archaeology',
      },
      {
        id: 'v-polonnaruwa',
        title: 'Gal Vihara & Polonnaruwa Royal Stone Inscriptions',
        description: 'A visual tour of the Polonnaruwa sacred quadrangle, Gal Vihara Kathikavatha rock inscription, and medieval Sinhala royal edicts.',
        category: 'Heritage Sites',
        duration: 'Documentary',
        thumbnail: image('image_services_gal', gal),
        searchQuery: 'Gal Vihara Polonnaruwa rock inscription Sri Lanka',
      },
      {
        id: 'v-anuradhapura',
        title: 'Anuradhapura Sacred City & Ancient Pillar Edicts',
        description: 'Discover ancient pillar and slab inscriptions surrounding Ruwanwelisaya, Abhayagiri, and Mihintale recording temple endowments and royal decrees.',
        category: 'Heritage Sites',
        duration: 'Documentary',
        thumbnail: image('image_services_ruwanwelisaya', ruwanwelisaya),
        searchQuery: 'Anuradhapura Mihintale ancient stone inscriptions Sri Lanka',
      }
    );

    return list;
  }, [heroVideoUrl, image]);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(videos.map((v) => v.category)))],
    [videos]
  );

  const filtered = useMemo(
    () => (selectedCategory === 'All' ? videos : videos.filter((v) => v.category === selectedCategory)),
    [videos, selectedCategory]
  );

  return (
    <main className="gallery-page">
      <PageHero title={t('Video Gallery')} image={image('image_services_banner', banner)} />

      <div className="gallery-content content-width">
        <div className="gallery-top-bar">
          <div className="gallery-switcher" role="navigation" aria-label="Gallery sections">
            <Link to="/gallery/images" className="gallery-switch-btn">
              <Images />{t('Image Gallery')}
            </Link>
            <Link to="/gallery/videos" className="gallery-switch-btn active">
              <Video />{t('Video Gallery')}
            </Link>
          </div>
        </div>

        <div className="gallery-filter-pills" role="tablist">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`gallery-pill ${selectedCategory === cat ? 'active' : ''}`}
              onClick={() => setSelectedCategory(cat)}
            >
              {t(cat)}
            </button>
          ))}
        </div>

        <div className="gallery-video-grid">
          {filtered.map((item) => (
            <article key={item.id} className="gallery-video-card">
              <button
                type="button"
                className="gallery-video-thumb"
                onClick={() => setActiveVideo(item)}
                aria-label={`Play ${item.title}`}
              >
                <img src={item.thumbnail} alt={item.title} loading="lazy" />
                <span className="gallery-play-badge">
                  <Play fill="currentColor" />
                </span>
                <span className="gallery-card-tag">{t(item.category)}</span>
              </button>
              <div className="gallery-video-meta">
                <div className="gallery-video-meta-top">
                  <span><Film />{t(item.category)}</span>
                  <span><Clock />{item.duration}</span>
                </div>
                <h3>{t(item.title)}</h3>
                <p>{t(item.description)}</p>
              </div>
            </article>
          ))}
        </div>
      </div>

      {activeVideo && (
        <div className="gallery-lightbox" role="dialog" aria-modal="true" onClick={() => setActiveVideo(null)}>
          <div className="gallery-lightbox-inner video-modal" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="gallery-lightbox-close"
              onClick={() => setActiveVideo(null)}
              aria-label="Close"
            >
              <X />
            </button>
            <div className="gallery-video-player-wrap">
              {activeVideo.videoUrl ? (
                <video src={activeVideo.videoUrl} controls autoPlay playsInline />
              ) : (
                <div className="gallery-video-placeholder">
                  <img src={activeVideo.thumbnail} alt={activeVideo.title} />
                  <div className="gallery-video-placeholder-overlay">
                    <Film />
                    <p>{t('Upload a video in Admin → Site Content or explore related heritage documentaries on YouTube.')}</p>
                    {activeVideo.searchQuery && (
                      <a
                        className="primary-button"
                        href={`https://www.youtube.com/results?search_query=${encodeURIComponent(activeVideo.searchQuery)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Play fill="currentColor" />{t('Watch Related Documentaries')}
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="gallery-lightbox-caption">
              <div>
                <h3>{t(activeVideo.title)}</h3>
                <p>{t(activeVideo.description)}</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
