import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  collection,
  type Unsubscribe,
} from 'firebase/firestore';
import defaultFirebaseConfig from '../firebase-applet-config.json';
import {
  DEFAULT_EVENT_SETTINGS,
  type EventSettings,
  type Reservation,
  type ReservationFormInput,
  type ReservationStatus,
} from './types/reservation';
import {
  calculateTotalGuests,
  FIELD_LIMITS,
  generateReservationDocId,
  generateReservationReference,
  mergeEventSettings,
  normalizeFormInput,
  sanitizeImageUrl,
  sanitizeText,
} from './utils/reservations';

export const ADMIN_EMAILS = ['mhzonesante@gmail.com'] as const;

const env = import.meta.env;

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || defaultFirebaseConfig.apiKey,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || defaultFirebaseConfig.authDomain,
  projectId: env.VITE_FIREBASE_PROJECT_ID || defaultFirebaseConfig.projectId,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || defaultFirebaseConfig.storageBucket,
  messagingSenderId:
    env.VITE_FIREBASE_MESSAGING_SENDER_ID || defaultFirebaseConfig.messagingSenderId,
  appId: env.VITE_FIREBASE_APP_ID || defaultFirebaseConfig.appId,
};

const firestoreDatabaseId =
  env.VITE_FIREBASE_DATABASE_ID || defaultFirebaseConfig.firestoreDatabaseId;

const app = initializeApp(firebaseConfig);
export const db = firestoreDatabaseId
  ? getFirestore(app, firestoreDatabaseId)
  : getFirestore(app);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Veuillez vérifier votre configuration Firebase.');
    }
  }
}

void testConnection();

export function isAuthorizedAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return ADMIN_EMAILS.includes(email.toLowerCase() as (typeof ADMIN_EMAILS)[number]);
}

export async function checkIsAdminUser(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (isAuthorizedAdminEmail(user.email)) return true;

  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    return adminSnap.exists();
  } catch {
    return false;
  }
}

export async function signInAdminWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutAdmin(): Promise<void> {
  await signOut(auth);
}

function toDate(value: unknown): Date | null {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  return null;
}

function mapReservationDoc(id: string, data: Record<string, unknown>): Reservation {
  const adults = typeof data.adults === 'number' ? data.adults : 0;
  const children = typeof data.children === 'number' ? data.children : 0;
  const statusRaw = data.status;
  const status: ReservationStatus =
    statusRaw === 'confirmed' || statusRaw === 'cancelled' ? statusRaw : 'pending';

  return {
    id,
    reference: typeof data.reference === 'string' ? data.reference : id,
    lastName: typeof data.lastName === 'string' ? data.lastName : '',
    firstName: typeof data.firstName === 'string' ? data.firstName : '',
    phone: typeof data.phone === 'string' ? data.phone : '',
    email: typeof data.email === 'string' ? data.email : '',
    adults,
    children,
    totalGuests:
      typeof data.totalGuests === 'number'
        ? data.totalGuests
        : calculateTotalGuests(adults, children),
    specialRequest: typeof data.specialRequest === 'string' ? data.specialRequest : '',
    status,
    internalNote: typeof data.internalNote === 'string' ? data.internalNote : '',
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

/**
 * Public write-only creation of a reservation request.
 * Never sets status to confirmed — always starts as 'pending'.
 */
export async function createReservation(
  rawInput: ReservationFormInput,
): Promise<{ id: string; reference: string }> {
  const input = normalizeFormInput(rawInput);
  const docId = generateReservationDocId();
  const reference = generateReservationReference();
  const path = `reservations/${docId}`;

  const payload = {
    reference,
    lastName: input.lastName,
    firstName: input.firstName,
    phone: input.phone,
    email: input.email,
    adults: input.adults,
    children: input.children,
    totalGuests: calculateTotalGuests(input.adults, input.children),
    specialRequest: input.specialRequest,
    status: 'pending' as const,
    internalNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'reservations', docId), payload);
    return { id: docId, reference };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeReservations(
  onData: (reservations: Reservation[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = 'reservations';
  const q = query(
    collection(db, path),
    orderBy('createdAt', 'desc'),
    limit(500),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((snap) =>
        mapReservationDoc(snap.id, snap.data() as Record<string, unknown>),
      );
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export interface ReservationAdminPatch {
  lastName?: string;
  firstName?: string;
  phone?: string;
  email?: string;
  adults?: number;
  children?: number;
  specialRequest?: string;
  status?: ReservationStatus;
  internalNote?: string;
}

export async function updateReservationAdmin(
  reservation: Reservation,
  patch: ReservationAdminPatch,
): Promise<void> {
  const path = `reservations/${reservation.id}`;
  const nextAdults =
    typeof patch.adults === 'number' ? Math.floor(patch.adults) : reservation.adults;
  const nextChildren =
    typeof patch.children === 'number' ? Math.floor(patch.children) : reservation.children;

  const updatePayload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (patch.lastName !== undefined) {
    updatePayload.lastName = sanitizeText(patch.lastName, FIELD_LIMITS.lastNameMax);
  }
  if (patch.firstName !== undefined) {
    updatePayload.firstName = sanitizeText(patch.firstName, FIELD_LIMITS.firstNameMax);
  }
  if (patch.phone !== undefined) {
    updatePayload.phone = sanitizeText(patch.phone, FIELD_LIMITS.phoneMax);
  }
  if (patch.email !== undefined) {
    updatePayload.email = sanitizeText(patch.email, FIELD_LIMITS.emailMax);
  }
  if (patch.specialRequest !== undefined) {
    updatePayload.specialRequest = sanitizeText(
      patch.specialRequest,
      FIELD_LIMITS.specialRequestMax,
    );
  }
  if (patch.internalNote !== undefined) {
    updatePayload.internalNote = sanitizeText(
      patch.internalNote,
      FIELD_LIMITS.internalNoteMax,
    );
  }
  if (patch.status !== undefined) {
    updatePayload.status = patch.status;
  }
  if (patch.adults !== undefined || patch.children !== undefined) {
    updatePayload.adults = nextAdults;
    updatePayload.children = nextChildren;
    updatePayload.totalGuests = calculateTotalGuests(nextAdults, nextChildren);
  }

  try {
    await updateDoc(doc(db, 'reservations', reservation.id), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteReservationAdmin(reservationId: string): Promise<void> {
  const path = `reservations/${reservationId}`;
  try {
    await deleteDoc(doc(db, 'reservations', reservationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const EVENT_SETTINGS_DOC_PATH = 'eventSettings/nye2027';

export async function fetchEventSettings(): Promise<EventSettings> {
  try {
    const snap = await getDoc(doc(db, 'eventSettings', 'nye2027'));
    if (!snap.exists()) return { ...DEFAULT_EVENT_SETTINGS };
    const data = snap.data() as Record<string, unknown>;
    return {
      ...mergeEventSettings(data),
      updatedAt: toDate(data.updatedAt),
      updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
    };
  } catch {
    return { ...DEFAULT_EVENT_SETTINGS };
  }
}

/**
 * Live real-time listener on eventSettings/nye2027.
 * Any edit saved from the back-office propagates immediately to every open
 * browser and Netlify deployment connected to this Firebase project.
 */
export function subscribeEventSettings(
  onData: (settings: EventSettings) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'eventSettings', 'nye2027'),
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_EVENT_SETTINGS });
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      onData({
        ...mergeEventSettings(data),
        updatedAt: toDate(data.updatedAt),
        updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
      });
    },
    () => {
      onData({ ...DEFAULT_EVENT_SETTINGS });
    },
  );
}

export async function saveEventSettings(settings: EventSettings): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentification administrateur requise.');
  }

  const payload = {
    schedule: sanitizeText(settings.schedule, FIELD_LIMITS.scheduleMax),
    price: sanitizeText(settings.price, FIELD_LIMITS.priceMax),
    menu: sanitizeText(settings.menu, FIELD_LIMITS.menuMax),
    address: sanitizeText(settings.address, FIELD_LIMITS.addressMax),
    program: sanitizeText(settings.program, FIELD_LIMITS.programMax),
    contactPhone: sanitizeText(settings.contactPhone, FIELD_LIMITS.contactPhoneMax),
    whatsappNote: sanitizeText(settings.whatsappNote, FIELD_LIMITS.whatsappNoteMax),

    brandName: sanitizeText(settings.brandName, FIELD_LIMITS.brandNameMax),
    eventTitle: sanitizeText(settings.eventTitle, FIELD_LIMITS.eventTitleMax),
    eventYear: sanitizeText(settings.eventYear, FIELD_LIMITS.eventYearMax),
    eventSubtitle: sanitizeText(settings.eventSubtitle, FIELD_LIMITS.eventSubtitleMax),
    eventDateLabel: sanitizeText(settings.eventDateLabel, FIELD_LIMITS.eventDateLabelMax),
    countdownTarget: sanitizeText(settings.countdownTarget, FIELD_LIMITS.countdownTargetMax),
    countdownReachedText: sanitizeText(
      settings.countdownReachedText,
      FIELD_LIMITS.countdownReachedTextMax,
    ),
    ctaLabel: sanitizeText(settings.ctaLabel, FIELD_LIMITS.ctaLabelMax),
    ctaCaption: sanitizeText(settings.ctaCaption, FIELD_LIMITS.ctaCaptionMax),
    marqueeText: sanitizeText(settings.marqueeText, FIELD_LIMITS.marqueeTextMax),

    invitationKicker: sanitizeText(settings.invitationKicker, FIELD_LIMITS.invitationKickerMax),
    invitationTitle: sanitizeText(settings.invitationTitle, FIELD_LIMITS.invitationTitleMax),
    invitationBody: sanitizeText(settings.invitationBody, FIELD_LIMITS.invitationBodyMax),
    invitationBadgeLabel: sanitizeText(
      settings.invitationBadgeLabel,
      FIELD_LIMITS.invitationBadgeLabelMax,
    ),
    invitationBadgeDate: sanitizeText(
      settings.invitationBadgeDate,
      FIELD_LIMITS.invitationBadgeDateMax,
    ),

    maisonKicker: sanitizeText(settings.maisonKicker, FIELD_LIMITS.maisonKickerMax),
    maisonTitle: sanitizeText(settings.maisonTitle, FIELD_LIMITS.maisonTitleMax),
    maisonBody: sanitizeText(settings.maisonBody, FIELD_LIMITS.maisonBodyMax),
    maisonCard1Title: sanitizeText(settings.maisonCard1Title, FIELD_LIMITS.maisonCard1TitleMax),
    maisonCard1Subtitle: sanitizeText(
      settings.maisonCard1Subtitle,
      FIELD_LIMITS.maisonCard1SubtitleMax,
    ),
    maisonCard2Title: sanitizeText(settings.maisonCard2Title, FIELD_LIMITS.maisonCard2TitleMax),
    maisonCard2Subtitle: sanitizeText(
      settings.maisonCard2Subtitle,
      FIELD_LIMITS.maisonCard2SubtitleMax,
    ),

    menuTitle: sanitizeText(settings.menuTitle, FIELD_LIMITS.menuTitleMax),
    menuSubtitle: sanitizeText(settings.menuSubtitle, FIELD_LIMITS.menuSubtitleMax),
    menuNoticeLabel: sanitizeText(settings.menuNoticeLabel, FIELD_LIMITS.menuNoticeLabelMax),
    menuNoticeText: sanitizeText(settings.menuNoticeText, FIELD_LIMITS.menuNoticeTextMax),

    soireeKicker: sanitizeText(settings.soireeKicker, FIELD_LIMITS.soireeKickerMax),
    soireeTitle: sanitizeText(settings.soireeTitle, FIELD_LIMITS.soireeTitleMax),
    soireeBody: sanitizeText(settings.soireeBody, FIELD_LIMITS.soireeBodyMax),
    pillar1Title: sanitizeText(settings.pillar1Title, FIELD_LIMITS.pillarTitleMax),
    pillar1Text: sanitizeText(settings.pillar1Text, FIELD_LIMITS.pillarTextMax),
    pillar2Title: sanitizeText(settings.pillar2Title, FIELD_LIMITS.pillarTitleMax),
    pillar2Text: sanitizeText(settings.pillar2Text, FIELD_LIMITS.pillarTextMax),
    pillar3Title: sanitizeText(settings.pillar3Title, FIELD_LIMITS.pillarTitleMax),
    pillar3Text: sanitizeText(settings.pillar3Text, FIELD_LIMITS.pillarTextMax),

    shareKicker: sanitizeText(settings.shareKicker, FIELD_LIMITS.shareKickerMax),
    shareTitle: sanitizeText(settings.shareTitle, FIELD_LIMITS.shareTitleMax),
    shareBody: sanitizeText(settings.shareBody, FIELD_LIMITS.shareBodyMax),
    finaleSubtitle: sanitizeText(settings.finaleSubtitle, FIELD_LIMITS.finaleSubtitleMax),

    logoUrl: sanitizeImageUrl(settings.logoUrl),
    heroBackgroundUrl: sanitizeImageUrl(settings.heroBackgroundUrl),
    invitationPhotoUrl: sanitizeImageUrl(settings.invitationPhotoUrl),
    maisonPhoto1Url: sanitizeImageUrl(settings.maisonPhoto1Url),
    maisonPhoto2Url: sanitizeImageUrl(settings.maisonPhoto2Url),
    soireePhotoUrl: sanitizeImageUrl(settings.soireePhotoUrl),
    finaleBackgroundUrl: sanitizeImageUrl(settings.finaleBackgroundUrl),

    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };

  try {
    await setDoc(doc(db, 'eventSettings', 'nye2027'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, EVENT_SETTINGS_DOC_PATH);
  }
}
