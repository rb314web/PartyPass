import { shrinkImage } from '../../utils/shrinkImage';
import { tr } from '../../i18n/tr';
import { getIntlLocale } from '../../utils/locale';
// services/firebase/eventService.ts
import {
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  getDocsFromServer,
  getCountFromServer,
  runTransaction,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  onSnapshot,
  deleteField,
  writeBatch,
  Timestamp,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { auth, getFirebaseStorage } from '../../config/firebase';
import { db } from '../../config/firestore';
import {
  FirebaseEvent,
  COLLECTIONS,
  CreateEventData as BaseCreateEventData,
} from '../../types/firebase';
import { Event, Activity } from '../../types';
import { AnalyticsService } from './analyticsService';
import { notificationService } from '../notificationService';
import { eventCommand, refreshDashboard } from './eventCommand';

export type EventStatus = 'active' | 'completed' | 'cancelled';

/** Stare dokumenty ze statusem draft traktujemy jak aktywne. */
function normalizeEventStatus(status: string): EventStatus {
  if (status === 'draft' || status === 'active') return 'active';
  if (status === 'completed') return 'completed';
  if (status === 'cancelled') return 'cancelled';
  return 'active';
}

export interface CreateEventData extends BaseCreateEventData {
  reminderDays?: number[];
  category?: string;
  tags?: string[];
  isPublic?: boolean;
  settings?: {
    allowGuestInvites: boolean;
    requireApproval: boolean;
    sendReminders: boolean;
    reminderDays: number[];
  };
  image?: File;
}

export interface UpdateEventData extends Partial<CreateEventData> {
  coverSource?: Event['coverSource'];
  status?: EventStatus;
  dresscode?: string;
  additionalInfo?: string;
}

// Ignore live attendance and RSVP counters when comparing an open form with Firestore.
function verifyEventEdit(original: Event, current: Event, patch: UpdateEventData) {
  const keys = new Set<keyof Event>(['id', 'userId', 'status', 'timeZone']);
  for (const key of Object.keys(patch)) {
    if (key in current && patch[key as keyof UpdateEventData] !== undefined)
      keys.add(key as keyof Event);
  }
  if (patch.image || patch.coverSource || patch.coverPattern) {
    keys.add('imageUrl');
    keys.add('coverSource');
    keys.add('coverPattern');
  }
  if (patch.location !== undefined) {
    keys.add('latitude');
    keys.add('longitude');
  }
  for (const key of keys) {
    if (JSON.stringify(original[key]) !== JSON.stringify(current[key])) {
      throw Object.assign(new Error(
        tr('Wydarzenie zmieniło się w trakcie edycji. Odśwież stronę i sprawdź aktualne dane.')
      ), { code: 'failed-precondition' });
    }
  }
}

export interface EventFilters {
  status?: EventStatus;
  category?: string;
  dateFrom?: Date;
  dateTo?: Date;
  search?: string;
}

export interface EventStats {
  totalEvents: number;
  activeEvents: number;
  completedEvents: number;
  cancelledEvents: number;
  totalGuests: number;
  acceptedGuests: number;
  pendingGuests: number;
  declinedGuests: number;
  responseRate: number;
  eventsThisMonth: number;
  guestsThisMonth: number;
  upcomingEvents: number;
}

export interface EventChartData {
  month: string;
  events: number;
  guests: number;
  date: Date;
}

// Sprzątanie konta musi odnaleźć również starsze okładki po usunięciu wydarzenia.
async function uploadEventImage(userId: string, original: File) {
  const [image, { ref, uploadBytes, getDownloadURL }, storage] = await Promise.all([
    shrinkImage(original),
    import('firebase/storage'),
    getFirebaseStorage(),
  ]);
  const file = ref(storage, `events/${userId}/${crypto.randomUUID()}_${image.name}`);
  await uploadBytes(file, image);
  try {
    return await getDownloadURL(file);
  } catch (error) {
    // No event write has started for this unique object.
    const { deleteObject } = await import('firebase/storage');
    await deleteObject(file).catch(() => console.warn('Nie usunięto przesłanej okładki.'));
    throw error;
  }
}

async function releaseCover(owner: string, url?: string) {
  if (!url || auth.currentUser?.uid !== owner) return;
  try {
    const [{ ref, deleteObject }, storage] = await Promise.all([
      import('firebase/storage'), getFirebaseStorage(),
    ]);
    const file = ref(storage, url);
    if (file.bucket !== ref(storage).bucket || file.parent?.fullPath !== 'events/' + owner) return;
    const refs = await getDocsFromServer(query(
      collection(db, COLLECTIONS.EVENTS),
      where('userId', '==', owner), where('imageUrl', '==', url), limit(1)
    ));
    if (refs.empty) await deleteObject(file);
  } catch {
    console.warn('Nie udało się potwierdzić usunięcia nieużywanej okładki.');
  }
}

// A lost acknowledgement may still mean the write committed.
function rejectedWrite(error: unknown) {
  const code = (error as {code?: string})?.code?.replace(/^functions\//, '');
  return ['invalid-argument','permission-denied','unauthenticated','not-found',
    'resource-exhausted','failed-precondition'].includes(code ?? '');
}

export function summarizeEvents(events: Event[], now = new Date()): EventStats {
  const active = events.filter(event => event.status === 'active');
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const recent = events.filter(event => event.createdAt >= monthStart);
  const places = (items: Event[]) =>
    items.reduce((sum, event) => sum + (event.guestCount || 0), 0);
  const acceptedGuests = active.reduce(
    (sum, event) => sum + (event.acceptedCount || 0),
    0
  );
  const declinedGuests = active.reduce(
    (sum, event) => sum + (event.declinedCount || 0),
    0
  );
  const invited = places(active);
  return {
    totalEvents: events.length,
    activeEvents: active.length,
    completedEvents: events.filter(event => event.status === 'completed')
      .length,
    cancelledEvents: events.filter(event => event.status === 'cancelled')
      .length,
    // Limit konta obejmuje wszystkie miejsca. Odpowiedzi dotyczą wydarzeń aktywnych.
    totalGuests: places(events),
    acceptedGuests,
    declinedGuests,
    pendingGuests: active.reduce(
      (sum, event) => sum + (event.pendingCount || 0),
      0
    ),
    responseRate: invited
      ? Math.round(
          ((acceptedGuests +
            declinedGuests +
            active.reduce((sum, event) => sum + (event.maybeCount || 0), 0)) *
            100) /
            invited
        )
      : 0,
    eventsThisMonth: recent.length,
    guestsThisMonth: places(recent),
    upcomingEvents: active.filter(event => event.date > now).length,
  };
}

export class EventService {
  // Get event by ID
  static async getEventById(
    eventId: string,
    userId?: string
  ): Promise<Event | null> {
    const snapshot = await getDoc(doc(db, COLLECTIONS.EVENTS, eventId));
    if (!snapshot.exists()) return null;
    const data = snapshot.data() as FirebaseEvent;
    if (userId && data.userId !== userId) return null;
    return this.convertFirebaseEventToEvent(eventId, data);
  }

  // Create new event
  static async createEvent(
    userId: string,
    eventData: CreateEventData
  ): Promise<Event> {
    try {
      const imageUrl = eventData.image
        ? await uploadEventImage(userId, eventData.image)
        : undefined;

      const docRef = await eventCommand('create', {
        userId,
        title: eventData.title,
        description: eventData.description,
        date: eventData.date.getTime(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        rsvpDeadline: eventData.rsvpDeadline?.getTime() ?? null,
        location: eventData.location,
        latitude: eventData.latitude ?? null,
        longitude: eventData.longitude ?? null,
        maxGuests: eventData.maxGuests,
        category: eventData.category || 'other',
        tags: eventData.tags ?? [],
        allowPlusOne: eventData.allowPlusOne ?? false,
        requireRSVP: eventData.requireRSVP ?? true,
        settings: eventData.settings ?? null,
        reminderDays: eventData.reminderDays ?? [],
        coverPattern: eventData.coverPattern ?? null,
        dresscode: eventData.dresscode ?? '',
        additionalInfo: eventData.additionalInfo ?? '',
        imageUrl: imageUrl ?? null,
      }).catch(async error => {
        if (imageUrl && rejectedWrite(error)) await releaseCover(userId, imageUrl);
        throw error;
      });

      // Track analytics for event creation
      try {
        await AnalyticsService.trackMetric(
          userId,
          'event_created',
          1,
          {
            eventType: eventData.category || 'other',
            maxGuests: eventData.maxGuests,
            hasImage: !!imageUrl,
            location: eventData.location,
            isPublic: false,
          },
          docRef.id
        );
      } catch (analyticsError) {
        console.warn(
          'Failed to track event creation analytics:',
          analyticsError
        );
      }

      // Create activity for event creation
      try {
        await EventService.createActivityWithNotification(
          {
            type: 'event_created',
            eventTitle: eventData.title,
            message: `Utworzono wydarzenie "${eventData.title}"`,
            eventId: docRef.id,
          },
          userId
        );
      } catch (activityError) {
        console.warn(
          'Failed to create activity for event creation:',
          activityError
        );
      }

      const created = await this.getEventById(docRef.id, userId);
      if (!created)
        throw new Error(tr('Nie udało się odczytać zapisanego wydarzenia.'));
      return created;
    } catch (error: any) {
      throw new Error(tr('Błąd podczas tworzenia wydarzenia: {{message}}', { message: error.message }));
    }
  }

  // Update event
  static async updateEvent(
    eventId: string,
    updateData: UpdateEventData,
    original?: Event
  ): Promise<Event> {
    try {
      const eventRef = doc(db, COLLECTIONS.EVENTS, eventId);
      const updateFields: Partial<FirebaseEvent> = {
        updatedAt: Timestamp.now(),
      };
      if (updateData.coverSource)
        updateFields.coverSource = updateData.coverSource;
      if (updateData.coverPattern)
        updateFields.coverPattern = updateData.coverPattern;
      if (updateData.title) updateFields.title = updateData.title;
      if (updateData.description !== undefined)
        updateFields.description = updateData.description;
      if (updateData.date) {
        updateFields.date = Timestamp.fromDate(updateData.date);
      }
      if (updateData.rsvpDeadline !== undefined)
        updateFields.rsvpDeadline = updateData.rsvpDeadline
          ? Timestamp.fromDate(updateData.rsvpDeadline)
          : (null as unknown as Timestamp);
      if (updateData.location) updateFields.location = updateData.location;
      if (updateData.maxGuests) updateFields.maxGuests = updateData.maxGuests;
      if (updateData.category) updateFields.category = updateData.category;
      if (updateData.tags) updateFields.tags = updateData.tags;
      if (updateData.isPrivate !== undefined) updateFields.isPublic = false;
      if (updateData.allowPlusOne !== undefined)
        updateFields.allowPlusOne = updateData.allowPlusOne;
      if (updateData.requireRSVP !== undefined)
        updateFields.requireRSVP = updateData.requireRSVP;
      if (updateData.settings)
        updateFields.settings = {
          ...updateData.settings,
          sendReminders: false,
        };
      if (updateData.status) updateFields.status = updateData.status;
      if (updateData.dresscode !== undefined)
        updateFields.dresscode = updateData.dresscode;
      if (updateData.additionalInfo !== undefined)
        updateFields.additionalInfo = updateData.additionalInfo;

      const existingSnap = await getDoc(eventRef);
      if (existingSnap.exists()) {
        const existing = existingSnap.data() as FirebaseEvent;
        if (existing.status === 'draft' && !updateData.status) {
          updateFields.status = 'active';
        }
        if (!existing.organizerEmail?.trim() && auth.currentUser?.email) {
          updateFields.organizerEmail = auth.currentUser.email.trim();
        }
        if (!existing.organizerPhone?.trim()) {
          const userDoc = await getDoc(
            doc(db, COLLECTIONS.USERS, existing.userId)
          );
          const phone = (
            userDoc.data()?.phoneNumber as string | undefined
          )?.trim();
          if (phone) {
            updateFields.organizerPhone = phone;
          }
        }
      }

      // Handle image upload
      if (updateData.image) {
        const owner = existingSnap.data()?.userId;
        if (!owner || owner !== auth.currentUser?.uid)
          throw new Error(tr('Brak dostępu do wydarzenia.'));
        updateFields.imageUrl = await uploadEventImage(owner, updateData.image);
        updateFields.coverSource = 'photo';
      }
      const coordinates =
        Number.isFinite(updateData.latitude) &&
        Number.isFinite(updateData.longitude)
          ? { latitude: updateData.latitude!, longitude: updateData.longitude! }
          : updateData.location !== undefined &&
              updateData.location !== existingSnap.data()?.location
            ? { latitude: deleteField(), longitude: deleteField() }
            : {};
      if (updateData.reminderDays) {
        const days = [7,1].filter(day => updateData.reminderDays?.includes(day));
        updateFields.settings = {
          allowGuestInvites: false,
          requireApproval: false,
          ...existingSnap.data()?.settings,
          ...updateData.settings,
          automaticEmail: days.length > 0,
          sendReminders: days.length > 0,
          reminderDays: days,
        };
      }
      const owner = existingSnap.data()?.userId;
      try {
        await runTransaction(db, async tx => {
          const snapshot = await tx.get(eventRef);
          if (!snapshot.exists() || !existingSnap.exists()) {
            throw Object.assign(new Error(tr('Wydarzenie już nie istnieje.')), { code: 'not-found' });
          }
          const current = this.convertFirebaseEventToEvent(eventId, snapshot.data() as FirebaseEvent);
          const baseline = original ?? this.convertFirebaseEventToEvent(eventId, existingSnap.data() as FirebaseEvent);
          verifyEventEdit(baseline, current, updateData);
          tx.update(eventRef, { ...updateFields, ...coordinates });
        });
      } catch (error) {
        if (owner && updateFields.imageUrl && rejectedWrite(error))
          await releaseCover(owner, updateFields.imageUrl);
        throw error;
      }
      if (owner && updateFields.imageUrl)
        await releaseCover(owner, existingSnap.data()?.imageUrl);
      return await this.finishEventUpdate(eventId, owner || '', updateData);
    } catch (error: any) {
      throw new Error(tr('Błąd podczas aktualizacji wydarzenia: {{message}}', { message: error.message }));
    }
  }

  static async completeIfPast(eventId: string, userId: string) {
    const result = await eventCommand('completeIfPast', { eventId, userId });
    if (result.changed) {
      void AnalyticsService.trackMetric(userId, 'event_updated', 1, {
        fieldsUpdated: ['status'], hasNewImage: false, statusChanged: true,
      }, eventId).catch(error => console.warn('Event analytics failed:', error));
    }
    return result.retryAfterMs;
  }

  private static async finishEventUpdate(
    eventId: string,
    owner: string,
    updateData: UpdateEventData
  ): Promise<Event> {
    refreshDashboard();

    // Track analytics for event update
    try {
      await AnalyticsService.trackMetric(
        owner,
        'event_updated',
        1,
        {
          fieldsUpdated: Object.keys(updateData).filter(
            key => key !== 'image'
          ),
          hasNewImage: !!updateData.image,
          statusChanged: !!updateData.status,
        },
        eventId
      );
    } catch (analyticsError) {
      console.warn('Failed to track event update analytics:', analyticsError);
    }

    const updatedDoc = await getDoc(doc(db, COLLECTIONS.EVENTS, eventId));
    const eventData = updatedDoc.data() as FirebaseEvent;
    await EventService.createActivityWithNotification(
      {
        type: updateData.status === 'cancelled' ? 'event_cancelled' : 'event_updated',
        eventTitle: eventData.title,
        message: updateData.status === 'cancelled'
          ? `Odwołano wydarzenie "${eventData.title}"`
          : updateData.status === 'active'
          ? `Przywrócono wydarzenie "${eventData.title}"`
          : `Zaktualizowano wydarzenie "${eventData.title}"`,
        eventId,
      },
      eventData.userId
    );

    const updatedEvent = this.convertFirebaseEventToEvent(eventId, eventData);
    return updatedEvent;
  }

  // Delete event
  static async deleteEvent(eventId: string): Promise<void> {
    try {
      // Pobierz dane wydarzenia przed usunięciem
      const eventDoc = await getDoc(doc(db, COLLECTIONS.EVENTS, eventId));
      if (!eventDoc.exists()) {
        throw new Error(tr('Wydarzenie nie istnieje'));
      }

      const eventData = eventDoc.data() as FirebaseEvent;
      await eventCommand('delete', { eventId });

      await releaseCover(eventData.userId, eventData.imageUrl);

      // Track analytics for event deletion
      try {
        await AnalyticsService.trackMetric(
          eventData.userId,
          'event_deleted',
          1,
          {
            eventType: eventData.category || 'other',
            hadGuests: eventData.guestCount > 0,
            guestCount: eventData.guestCount,
            eventStatus: eventData.status,
          },
          eventId
        );
      } catch (analyticsError) {
        console.warn(
          'Failed to track event deletion analytics:',
          analyticsError
        );
      }

      // Create notification for event deletion
      try {
        await notificationService.createSystemNotification(
          eventData.userId,
          'Wydarzenie usunięte',
          `Wydarzenie "${eventData.title}" zostało pomyślnie usunięte`,
          'medium'
        );
      } catch (notificationError) {
        console.warn(
          'Failed to create deletion notification:',
          notificationError
        );
      }

    } catch (error: any) {
      throw new Error(tr('Błąd podczas usuwania wydarzenia: {{message}}', { message: error.message }));
    }
  }

  // Duplicate event
  static async duplicateEvent(
    eventId: string,
    userId: string,
    duplicateData: {
      title: string;
      date: Date;
      includeGuests: boolean;
      guestAction: 'copy' | 'invite' | 'none';
    }
  ): Promise<{ id: string; warning?: string }> {
    const { id, seats } = await eventCommand('duplicate', {
      eventId,
      userId,
      title: duplicateData.title,
      date: duplicateData.date.getTime(),
      includeGuests: duplicateData.includeGuests,
    });
    if (
      !seats ||
      !duplicateData.includeGuests ||
      duplicateData.guestAction !== 'invite'
    ) {
      return { id };
    }

    // Kopia już istnieje. Błąd dostawy nie może spowodować ponownego kopiowania.
    try {
      const copy = await this.getEventById(id, userId);
      if (!copy) throw new Error(tr('Brak kopii'));
      const { NewRSVPService } = await import('./newRSVPService');
      const invitations = await NewRSVPService.generateInvitationsForEvent(id);
      let sent = 0;
      for (let i = 0; i < invitations.length; i += 100) {
        const batch = invitations.slice(i, i + 100);
        const result = await NewRSVPService.sendEmailInvitations(batch, copy, {
          method: 'email',
          kind: 'invitation',
          recipients: batch.map(guest => guest.eventGuestId),
        });
        sent += result.sent;
      }
      if (!invitations.length || sent !== invitations.length) {
        return {
          id,
          warning: tr('Kopia powstała. Wysłano {{sent}} z {{length}} zaproszeń. Sprawdź listę gości.', { sent, length: invitations.length }),
        };
      }
      return { id };
    } catch {
      return {
        id,
        warning:
          tr('Kopia powstała. Sprawdź historię wysyłki przed ponowieniem zaproszeń.'),
      };
    }
  }

  // Get total event count for user (efficient Firestore count query)
  static async getEventCount(userId: string): Promise<number> {
    const q = query(
      collection(db, COLLECTIONS.EVENTS),
      where('userId', '==', userId)
    );
    const snapshot = await getCountFromServer(q);
    return snapshot.data().count;
  }

  // Get user events with pagination
  static async getUserEvents(
    userId: string,
    filters: EventFilters = {},
    pageSize: number = 10,
    lastDoc?: QueryDocumentSnapshot<DocumentData>
  ): Promise<{
    events: Event[];
    lastDoc: QueryDocumentSnapshot<DocumentData> | null;
    hasMore: boolean;
  }> {
    try {
      let q = query(
        collection(db, COLLECTIONS.EVENTS),
        where('userId', '==', userId),
        orderBy('createdAt', 'desc'),
        limit(pageSize)
      );

      // Apply filters
      if (filters.status) {
        q = query(q, where('status', '==', filters.status));
      }

      if (filters.category) {
        q = query(q, where('category', '==', filters.category));
      }

      if (filters.dateFrom) {
        q = query(q, where('date', '>=', Timestamp.fromDate(filters.dateFrom)));
      }

      if (filters.dateTo) {
        q = query(q, where('date', '<=', Timestamp.fromDate(filters.dateTo)));
      }

      if (lastDoc) {
        q = query(q, startAfter(lastDoc));
      }

      const querySnapshot = await getDocs(q);
      const events: Event[] = [];

      querySnapshot.forEach(doc => {
        const eventData = doc.data() as FirebaseEvent;
        events.push(this.convertFirebaseEventToEvent(doc.id, eventData));
      });

      // Apply search filter in memory if needed
      let filteredEvents = events;
      if (filters.search) {
        const searchLower = filters.search.toLowerCase();
        filteredEvents = events.filter(
          event =>
            event.title.toLowerCase().includes(searchLower) ||
            event.description.toLowerCase().includes(searchLower) ||
            event.location.toLowerCase().includes(searchLower)
        );
      }

      const lastVisible = querySnapshot.docs[querySnapshot.docs.length - 1];
      const hasMore = querySnapshot.docs.length === pageSize;

      return {
        events: filteredEvents,
        lastDoc: lastVisible || null,
        hasMore,
      };
    } catch (error: any) {
      throw new Error(tr('Błąd podczas pobierania wydarzeń: {{message}}', { message: error.message }));
    }
  }

  // Kalendarz, mapa, najbliższy termin i statystyki korzystają z tych samych liczników.
  static async getDashboardEvents(userId: string): Promise<Event[]> {
    const snapshot = await getDocs(
      query(collection(db, COLLECTIONS.EVENTS), where('userId', '==', userId))
    );
    return snapshot.docs.map(item =>
      this.convertFirebaseEventToEvent(item.id, item.data() as FirebaseEvent)
    );
  }

  static async getEventStats(userId: string): Promise<EventStats> {
    return summarizeEvents(await this.getDashboardEvents(userId));
  }

  static async getEventChartData(userId: string): Promise<EventChartData[]> {
    const now = new Date();
    const chart = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
      return {
        month: date.toLocaleDateString(getIntlLocale(), { month: 'short' }),
        events: 0,
        guests: 0,
        date,
      };
    });
    for (const event of await this.getDashboardEvents(userId)) {
      const index =
        (event.createdAt.getFullYear() - now.getFullYear()) * 12 +
        event.createdAt.getMonth() -
        now.getMonth() +
        5;
      if (chart[index]) {
        chart[index].events++;
        chart[index].guests += event.guestCount;
      }
    }
    return chart;
  }

  static subscribeToActivities(
    userId: string,
    start: Date,
    end: Date,
    onChange: (rows: Activity[], cached: boolean) => void,
    onError: () => void
  ): () => void {
    const history = query(
      collection(db, COLLECTIONS.ACTIVITIES),
      where('userId', '==', userId),
      where('timestamp', '>=', Timestamp.fromDate(start)),
      where('timestamp', '<', Timestamp.fromDate(end)),
      orderBy('timestamp', 'desc')
    );
    return onSnapshot(
      history,
      { includeMetadataChanges: true },
      snapshot => {
        const rows = snapshot.docs.map(item => {
          const data = item.data({ serverTimestamps: 'estimate' });
          return {
            ...data,
            id: item.id,
            timestamp: data.timestamp.toDate(),
          } as Activity;
        });
        onChange(rows, snapshot.metadata.fromCache);
      },
      onError
    );
  }

  // Get recent activities
  static async getRecentActivities(
    userId: string,
    limitCount: number = 10
  ): Promise<Activity[]> {
    const q = query(
      collection(db, COLLECTIONS.ACTIVITIES),
      where('userId', '==', userId),
      orderBy('timestamp', 'desc'),
      limit(limitCount)
    );

    const snapshot = await getDocs(q);
    const activities = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
      timestamp: doc.data().timestamp?.toDate() || new Date(),
    })) as Activity[];

    return activities;
  }

  // Real-time events listener
  static subscribeToUserEvents(
    userId: string,
    callback: (
      events: Event[],
      changeType?: 'added' | 'modified' | 'removed',
      changedEventId?: string
    ) => void,
    filters: EventFilters = {},
    onError?: (error: Error) => void
  ): () => void {
    // Tymczasowo używamy tylko where, bez orderBy, dopóki indeks się nie zbuduje
    let q = query(
      collection(db, COLLECTIONS.EVENTS),
      where('userId', '==', userId)
    );

    // Apply filters
    if (filters.status) {
      q = query(q, where('status', '==', filters.status));
    }

    let previousEvents: Event[] = [];

    return onSnapshot(
      q,
      querySnapshot => {
        const events: Event[] = [];
        let changeType: 'added' | 'modified' | 'removed' | undefined;
        let changedEventId: string | undefined;

        // Process document changes for real-time detection
        querySnapshot.docChanges().forEach(change => {
          if (
            change.type === 'added' &&
            !previousEvents.find(e => e.id === change.doc.id)
          ) {
            changeType = 'added';
            changedEventId = change.doc.id;
          } else if (change.type === 'modified') {
            changeType = 'modified';
            changedEventId = change.doc.id;
          } else if (change.type === 'removed') {
            changeType = 'removed';
            changedEventId = change.doc.id;
          }
        });

        // Convert all events
        querySnapshot.forEach(doc => {
          const eventData = doc.data() as FirebaseEvent;
          events.push(this.convertFirebaseEventToEvent(doc.id, eventData));
        });

        // Apply search filter and manual sorting
        let filteredEvents = events;

        if (filters.search) {
          const searchLower = filters.search.toLowerCase();
          filteredEvents = events.filter(
            event =>
              event.title.toLowerCase().includes(searchLower) ||
              event.description.toLowerCase().includes(searchLower) ||
              event.location.toLowerCase().includes(searchLower)
          );
        }

        // Sortujemy ręcznie po createdAt
        filteredEvents.sort(
          (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
        );

        // Update previous events for next comparison
        previousEvents = [...filteredEvents];

        callback(filteredEvents, changeType, changedEventId);
      },
      error => {
        console.error('Error in events subscription:', error);
        onError?.(error);
      }
    );
  }
  // Convert Firebase event to app event
  static convertFirebaseEventToEvent(
    id: string,
    firebaseEvent: FirebaseEvent
  ): Event {
    return {
      id,
      userId: firebaseEvent.userId,
      title: firebaseEvent.title,
      imageUrl: firebaseEvent.imageUrl,
      coverPattern: firebaseEvent.coverPattern,
      coverSource: firebaseEvent.coverSource,
      description: firebaseEvent.description,
      timeZone: firebaseEvent.timeZone || 'Europe/Warsaw',
      date: firebaseEvent.date.toDate(),
      rsvpDeadline: firebaseEvent.rsvpDeadline
        ? firebaseEvent.rsvpDeadline.toDate()
        : undefined,
      location: firebaseEvent.location,
      latitude: firebaseEvent.latitude,
      longitude: firebaseEvent.longitude,
      tags: firebaseEvent.tags ?? [],
      isPrivate: firebaseEvent.isPublic !== true,
      allowPlusOne: firebaseEvent.allowPlusOne === true,
      requireRSVP: firebaseEvent.requireRSVP !== false,
      sendReminders: firebaseEvent.settings?.automaticEmail === true,
      reminderDays: firebaseEvent.settings?.automaticEmail
        ? [7, 1].filter(day => firebaseEvent.settings.reminderDays?.includes(day))
        : [],
      maxGuests: firebaseEvent.maxGuests,
      status: normalizeEventStatus(firebaseEvent.status),
      createdAt: firebaseEvent.createdAt.toDate(),
      guestCount: firebaseEvent.guestCount,
      acceptedCount: firebaseEvent.acceptedCount,
      pendingCount: firebaseEvent.pendingCount,
      declinedCount: firebaseEvent.declinedCount,
      maybeCount: firebaseEvent.maybeCount || 0,
      dresscode: firebaseEvent.dresscode,
      additionalInfo: firebaseEvent.additionalInfo,
      organizerEmail: firebaseEvent.organizerEmail,
      organizerPhone: firebaseEvent.organizerPhone,
      guests: [], // Używamy liczników zamiast tablicy gości
    };
  }

  // Helper function to create activity with notification
  static async createActivityWithNotification(
    activityData: {
      type: Activity['type'];
      message: string;
      eventTitle?: string;
      eventId?: string;
      contactId?: string;
      eventGuestId?: string;
    },
    userId: string
  ): Promise<void> {
    try {
      // Create activity
      const activityRef = await addDoc(collection(db, COLLECTIONS.ACTIVITIES), {
        ...activityData,
        timestamp: Timestamp.now(),
        userId: userId,
      });

      // Create notification from activity
      const activity: Activity = {
        id: activityRef.id,
        ...activityData,
        timestamp: new Date(),
      };

      await notificationService.createFromActivity(activity, userId);
    } catch (error) {
      console.error('Error creating activity with notification:', error);
      // Don't throw - this is a non-critical operation
    }
  }

  // Monitor Firebase connection status
  static subscribeToConnectionStatus(
    callback: (connected: boolean) => void
  ): () => void {
    // Simple connection monitoring using online/offline events
    const handleOnline = () => callback(true);
    const handleOffline = () => callback(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Initial state
    callback(navigator.onLine);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }

  // Batch operations for better performance
  static async batchUpdateEvents(
    updates: { eventId: string; data: Partial<UpdateEventData> }[]
  ): Promise<void> {
    const batch = writeBatch(db);

    updates.forEach(({ eventId, data }) => {
      const eventRef = doc(db, COLLECTIONS.EVENTS, eventId);
      batch.update(eventRef, {
        ...data,
        updatedAt: Timestamp.now(),
      });
    });

    await batch.commit();
    refreshDashboard();
  }
}
