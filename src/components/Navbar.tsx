import { useSiteContent } from '../context/SiteContentContext';
import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Mail, PhoneCall, Bell, CircleUserRound, Menu, X, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchPublicNotices, type SiteNotice } from '../services/api';
import { formatDate } from '../utils/formatters';
import { useDynamicTranslations } from '../hooks/useDynamicTranslations';
import sellipiLogo from '../assets/sellipi-logo.png';

export const navigation = [
  { label: 'Home', to: '/' },
  { label: 'Introduction to Inscription', to: '/introduction' },
  { label: 'Find Inscriptions', to: '/inscriptions' },
  { label: 'Translate', to: '/translate' },
  { label: 'About Us', to: '/about' },
  { label: 'Our Services', to: '/services' },
  { label: 'Contact Us', to: '/contact' },
];

export default function Navbar() {
  const { t, value, lang, setLang } = useSiteContent();
  const { isAuthenticated, username, logout, user } = useAuth();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notices, setNotices] = useState<SiteNotice[]>([]);
  const tr = useDynamicTranslations(notices.flatMap((n) => [n.title, n.category]));

  useEffect(() => {
    let active = true;
    const loadNotices = async () => {
      try {
        const list = await fetchPublicNotices();
        if (active) setNotices(list.slice(0, 5));
      } catch {
        // Ignore if API is offline
      }
    };
    void loadNotices();
    const onFocus = () => { void loadNotices(); };
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      window.removeEventListener('focus', onFocus);
    };
  }, []);
  return <header className="site-header">
    <div className="masthead">
      <Link to="/" className="masthead-curve" aria-label="Sellipi.lk home">
        <img src={sellipiLogo} alt="Sellipi.lk — Inscription Sri Lanka" className="masthead-logo" />
      </Link>
      <div className="masthead-inner">
        <div className="language-links" role="group" aria-label="Language switcher">
          <button type="button" lang="si" className={lang === 'si' ? 'is-active' : ''} aria-pressed={lang === 'si'} onClick={() => setLang('si')}>සිංහල</button>
          <button type="button" lang="en" className={lang === 'en' ? 'is-active' : ''} aria-pressed={lang === 'en'} onClick={() => setLang('en')}>English</button>
        </div>
        <div className="masthead-contact">
          <a href={`mailto:${value('contact_email')}`}><Mail aria-hidden="true" />{value('contact_email')}</a>
          <a href={`tel:${value('contact_dial')}`}><PhoneCall aria-hidden="true" />{value('contact_phone')}</a>
        </div>
      </div>
    </div>
    <div className="navigation-bar">
      <button className="mobile-menu icon-button" onClick={() => setMenuOpen(!menuOpen)} aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen}>{menuOpen ? <X /> : <Menu />}</button>
      <nav aria-label="Main navigation" className={menuOpen ? 'main-navigation is-open' : 'main-navigation'}>
        {navigation.map(item => <NavLink key={item.to} to={item.to} end={item.to === '/'} onClick={() => setMenuOpen(false)} className={({ isActive }) => isActive || (item.to === '/inscriptions' && pathname.startsWith('/inscription/')) ? 'active' : ''}>{t(item.label)}</NavLink>)}
        {isAuthenticated && user?.role === 'admin' && <NavLink to="/admin" onClick={() => setMenuOpen(false)} className={({ isActive }) => isActive ? 'active' : ''}>{t("Dashboard")}</NavLink>}
      </nav>
      <div className="navigation-account">
        <div className="notification-control">
          <button className="icon-button notification-bell" aria-label="Notifications" aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen(!notificationsOpen)}>
            <Bell fill="currentColor" />
            {notices.length > 0 && <span className="notification-badge" aria-label={`${notices.length} notices`}>{notices.length}</span>}
          </button>
          {notificationsOpen && (
            <div className="notification-popover" role="status">
              {notices.length === 0 ? (
                <p>{t("You have no new notifications.")}</p>
              ) : (
                <div className="notification-list">
                  <div className="notification-list-header">
                    <strong>{t("Special Notices")}</strong>
                    <Link to="/#notices" onClick={() => setNotificationsOpen(false)}>{t("View all")}</Link>
                  </div>
                  {notices.map((notice) => (
                    <Link
                      key={notice._id}
                      to="/#notices"
                      className="notification-item"
                      onClick={() => setNotificationsOpen(false)}
                    >
                      <span className="notification-item-title">{tr(notice.title)}</span>
                      <small>{tr(notice.category)} · {formatDate(notice.date)}</small>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <Link to={isAuthenticated ? user?.role === 'admin' ? '/admin' : '/account' : '/admin/login'} className="account-link"><CircleUserRound fill="currentColor" className="account-icon" /><span>{isAuthenticated ? `Hi, ${username}` : t('Sign In')}</span></Link>
        {isAuthenticated && <button className="icon-button logout-button" onClick={logout} aria-label="Sign out"><LogOut /></button>}
      </div>
    </div>
  </header>;
}
