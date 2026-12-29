import { MotionConfig } from 'framer-motion';
import { useEffect, useState } from 'react';
import { AdminPortal } from './components/AdminPortal';
import { DigitalInvitation } from './components/DigitalInvitation';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navigation } from './components/Navigation';
import { ReservationModal } from './components/ReservationModal';
import { ShareModal } from './components/ShareModal';
import { subscribeEventSettings } from './firebase';
import { DEFAULT_EVENT_SETTINGS, type EventSettings } from './types/reservation';
import { hasConfiguredEventDetails } from './utils/reservations';

function isAdminRoute(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.pathname === '/admin' ||
    window.location.pathname.startsWith('/admin/') ||
    window.location.hash === '#admin'
  );
}

export default function App() {
  const [adminView, setAdminView] = useState<boolean>(isAdminRoute);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [eventSettings, setEventSettings] =
    useState<EventSettings>(DEFAULT_EVENT_SETTINGS);

  useEffect(() => {
    const handleRouteChange = () => setAdminView(isAdminRoute());
    window.addEventListener('popstate', handleRouteChange);
    window.addEventListener('hashchange', handleRouteChange);
    return () => {
      window.removeEventListener('popstate', handleRouteChange);
      window.removeEventListener('hashchange', handleRouteChange);
    };
  }, []);

  useEffect(() => {
    const unsub = subscribeEventSettings((settings) => {
      setEventSettings(settings);
    });
    return unsub;
  }, []);

  useEffect(() => {
    const eventName = [eventSettings.eventTitle, eventSettings.eventYear]
      .map((v) => v.trim())
      .filter(Boolean)
      .join(' ');
    const datePart = eventSettings.eventDateLabel.trim();
    const parts = [eventSettings.brandName.trim() || 'LA PAUSE'];
    if (eventName) parts.push(eventName);
    document.title = `${parts.join(' — ')}${datePart ? ` | ${datePart}` : ''}`;
  }, [
    eventSettings.brandName,
    eventSettings.eventTitle,
    eventSettings.eventYear,
    eventSettings.eventDateLabel,
  ]);

  const navigateToAdmin = () => {
    window.history.pushState({}, '', '/admin');
    setAdminView(true);
    window.scrollTo({ top: 0 });
  };

  const navigateToPublic = () => {
    window.history.pushState({}, '', '/');
    setAdminView(false);
    window.scrollTo({ top: 0 });
  };

  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        {adminView ? (
          <AdminPortal
            eventSettings={eventSettings}
            onSettingsSaved={setEventSettings}
            onBackPublic={navigateToPublic}
          />
        ) : (
          <>
            <Navigation
              brandName={eventSettings.brandName}
              logoUrl={eventSettings.logoUrl}
              onOpenBooking={() => setBookingOpen(true)}
              onOpenShare={() => setShareOpen(true)}
              hasDetails={hasConfiguredEventDetails(eventSettings)}
            />
            <DigitalInvitation
              eventSettings={eventSettings}
              onOpenBooking={() => setBookingOpen(true)}
              onOpenShare={() => setShareOpen(true)}
              onGoAdmin={navigateToAdmin}
            />
            <ReservationModal
              isOpen={bookingOpen}
              onClose={() => setBookingOpen(false)}
            />
            <ShareModal
              isOpen={shareOpen}
              onClose={() => setShareOpen(false)}
              whatsappNote={eventSettings.whatsappNote}
              brandName={eventSettings.brandName}
              eventTitle={eventSettings.eventTitle}
              eventYear={eventSettings.eventYear}
              eventDateLabel={eventSettings.eventDateLabel}
              logoUrl={eventSettings.logoUrl}
            />
          </>
        )}
      </ErrorBoundary>
    </MotionConfig>
  );
}
