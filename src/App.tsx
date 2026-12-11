import { BrowserRouter, Routes, Route, useLocation, useParams } from 'react-router-dom';
import { lazy, Suspense, type ReactNode } from 'react';
import { AuthProvider } from './context/AuthContext';
import { SiteContentProvider } from './context/SiteContentContext';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import ProtectedRoute from './components/ProtectedRoute';
import ScrollToTop from './components/ScrollToTop';
import { Link } from 'react-router-dom';

const LandingPage = lazy(() => import('./pages/LandingPage'));
const ArchiveView = lazy(() => import('./pages/ArchiveView'));
const TranslatePage = lazy(() => import('./pages/TranslatePage'));
const DetailView = lazy(() => import('./pages/DetailView'));
const MapView = lazy(() => import('./pages/MapView'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const AdminLogin = lazy(() => import('./pages/AdminLogin'));
const AdminRegister = lazy(() => import('./pages/AdminRegister'));
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'));
const AboutPage = lazy(() => import('./pages/AboutPage'));
const ServicesPage = lazy(() => import('./pages/ServicesPage'));
const ImageGalleryPage = lazy(() => import('./pages/ImageGalleryPage'));
const VideoGalleryPage = lazy(() => import('./pages/VideoGalleryPage'));
const ContactPage = lazy(() => import('./pages/ContactPage'));
const IntroductionPage = lazy(() => import('./pages/IntroductionPage'));
const AccountPage = lazy(() => import('./pages/AccountPage'));
const AdminLayout = lazy(() => import('./pages/AdminLayout'));
const AdminOverview = lazy(() => import('./pages/AdminOverview'));
const AdminUsers = lazy(() => import('./pages/AdminUsers'));
const AdminNotes = lazy(() => import('./pages/AdminNotes'));
const AdminContent = lazy(() => import('./pages/AdminContent'));
const AdminEvents = lazy(() => import('./pages/AdminEvents'));
const AdminNotices = lazy(() => import('./pages/AdminNotices'));
const AdminPartners = lazy(() => import('./pages/AdminPartners'));

function SiteLayout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const authPage = pathname === '/admin/login' || pathname === '/admin/register' || pathname === '/forgot-password';
  return <div className="app-shell">{!authPage && <Navbar />}{children}{!authPage && <Footer />}</div>;
}

function InscriptionDetails() {
  const { id } = useParams();
  return <DetailView key={id} />;
}

function App() {
  return (
    <AuthProvider>
      <SiteContentProvider><BrowserRouter>
        <ScrollToTop />
        <SiteLayout>
          <Suspense fallback={<main className="state-message" role="status">Loading page…</main>}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/inscriptions" element={<ArchiveView />} />
            <Route path="/translate" element={<TranslatePage />} />
            <Route path="/inscription/:id" element={<InscriptionDetails />} />
            <Route path="/map" element={<MapView />} />
            <Route path="/introduction" element={<IntroductionPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/services" element={<ServicesPage />} />
            <Route path="/gallery" element={<ImageGalleryPage />} />
            <Route path="/gallery/images" element={<ImageGalleryPage />} />
            <Route path="/gallery/videos" element={<VideoGalleryPage />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/account" element={<ProtectedRoute><AccountPage /></ProtectedRoute>} />
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/admin/register" element={<AdminRegister />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route
              path="/admin"
              element={
                <ProtectedRoute roles={['admin']}>
                  <AdminLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<AdminOverview />} />
              <Route path="users" element={<AdminUsers />} />
              <Route path="notes" element={<AdminNotes />} />
              <Route path="content" element={<AdminContent />} />
              <Route path="inscriptions" element={<AdminDashboard />} />
              <Route path="events" element={<AdminEvents />} />
              <Route path="notices" element={<AdminNotices />} />
              <Route path="partners" element={<AdminPartners />} />
            </Route>
            <Route path="*" element={<main className="empty-page"><h1>Page not found</h1><Link className="primary-button" to="/">Back to Home</Link></main>} />
          </Routes>
          </Suspense>
        </SiteLayout>
      </BrowserRouter></SiteContentProvider>
    </AuthProvider>
  );
}

export default App;
