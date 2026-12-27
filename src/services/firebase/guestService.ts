// services/firebase/guestService.ts
import type { QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import {
  collection,
  doc as firebaseDoc,
  getDoc,
  getDocs,
  getAggregateFromServer,
  sum,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  Timestamp,
  QueryConstraint,
} from 'firebase/firestore';
import { db } from '../../config/firestore';
import { Guest, CreateGuestData, UpdateGuestData } from '../../types';
import {
  FirebaseGuest,
  FirebaseEvent,
  COLLECTIONS,
} from '../../types/firebase';
import { AnalyticsService } from './analyticsService';
import { eventCommand } from './eventCommand';
import { EventGuestService } from './eventGuestService';
import { standalonePhone } from '../../../functions/src/phone';

export interface GuestFilters {
  eventId?: string;
  status?: Guest['status'];
  search?: string;
  userId?: string;
}

const convertFirebaseGuestToGuest = (
  guestDoc: FirebaseGuest & { id: string },
  eventData?: FirebaseEvent
): Guest => {
  return {
    id: guestDoc.id,
    userId: guestDoc.userId,
    eventId: guestDoc.eventId,
    firstName: guestDoc.firstName,
    lastName: guestDoc.lastName,
    email: guestDoc.email,
    status: guestDoc.status,
    invitedAt: guestDoc.invitedAt.toDate(),
    respondedAt: guestDoc.respondedAt?.toDate(),
    createdAt: guestDoc.createdAt.toDate(),
    updatedAt: guestDoc.updatedAt?.toDate(),
    phone: standalonePhone(guestDoc) ?? undefined,
    dietaryRestrictions: guestDoc.dietaryRestrictions,
    notes: guestDoc.notes,
    plusOne: !!guestDoc.plusOne,
    eventName: eventData?.title || '',
    eventDate: eventData?.date.toDate() || new Date(),
    rsvpToken: guestDoc.rsvpToken,
  };
};

export class GuestService {
  // Plan rozlicza miejsca, w tym obie osoby na jednym zaproszeniu.
  static async getGuestCount(userId: string): Promise<number> {
    const events = query(
      collection(db, COLLECTIONS.EVENTS),
      where('userId', '==', userId)
    );
    const usage = await getAggregateFromServer(events, { seats: sum('guestCount') });
    return usage.data().seats;
  }

  /** Pojedynczy gość po ID (2 odczyty Firestore zamiast skanowania listy). */
  static async getGuestById(
    guestId: string,
    userId: string
  ): Promise<Guest | null> {
    try {
      const guestRef = firebaseDoc(db, COLLECTIONS.GUESTS, guestId);
      const guestDoc = await getDoc(guestRef);

      if (!guestDoc.exists()) {
        return null;
      }

      const guestData = guestDoc.data() as FirebaseGuest;
      if (guestData.userId !== userId) {
        return null;
      }

      const eventDoc = await getDoc(
        firebaseDoc(db, COLLECTIONS.EVENTS, guestData.eventId)
      );
      const eventData = eventDoc.data() as FirebaseEvent | undefined;

      if (!eventData) {
        return null;
      }

      return convertFirebaseGuestToGuest(
        { ...guestData, id: guestDoc.id },
        eventData
      );
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Nieznany błąd';
      throw new Error(`Błąd podczas pobierania gościa: ${message}`);
    }
  }

  // Get guests for user with pagination
  static async getUserGuests(
    userId: string,
    filters: GuestFilters = {},
    pageSize: number = 10,
    lastDoc?: QueryDocumentSnapshot<DocumentData>
  ): Promise<{
    guests: Guest[];
    lastDoc: QueryDocumentSnapshot<DocumentData> | null;
    hasMore: boolean;
  }> {
    try {
      let constraints: Array<QueryConstraint> = [
        where('userId', '==', userId),
        orderBy('createdAt', 'desc'),
      ];

      // Dodaj filtry tylko jeśli są zdefiniowane
      if (filters.eventId) {
        constraints.push(where('eventId', '==', filters.eventId));
      }

      if (filters.status) {
        constraints.push(where('status', '==', filters.status));
      }

      if (lastDoc) {
        constraints.push(startAfter(lastDoc));
      }

      constraints.push(limit(pageSize));

      let q = query(collection(db, COLLECTIONS.GUESTS), ...constraints);

      const querySnapshot = await getDocs(q);
      const guests: Guest[] = [];

      for (const doc of querySnapshot.docs) {
        const guestData = doc.data() as FirebaseGuest;

        // Pobierz dane wydarzenia dla każdego gościa
        const eventRef = firebaseDoc(db, COLLECTIONS.EVENTS, guestData.eventId);
        const eventDoc = await getDoc(eventRef);
        const eventData = eventDoc.data() as FirebaseEvent | undefined;

        if (eventData) {
          guests.push(
            convertFirebaseGuestToGuest({ ...guestData, id: doc.id }, eventData)
          );
        }
      }

      // Apply search filter if needed
      let filteredGuests = guests;
      if (filters.search) {
        const searchLower = filters.search.toLowerCase();
        filteredGuests = guests.filter(
          guest =>
            guest.firstName.toLowerCase().includes(searchLower) ||
            guest.lastName.toLowerCase().includes(searchLower) ||
            guest.email.toLowerCase().includes(searchLower)
        );
      }

      const lastVisible = querySnapshot.docs[querySnapshot.docs.length - 1];
      const hasMore = querySnapshot.docs.length === pageSize;

      return {
        guests: filteredGuests,
        lastDoc: lastVisible || null,
        hasMore,
      };
    } catch (error: any) {
      throw new Error(`Błąd podczas pobierania gości: ${error.message}`);
    }
  }

  // Create guest
  static async createGuest(
    userId: string,
    eventId: string,
    guestData: CreateGuestData
  ): Promise<Guest> {
    try {
      const eventRef = firebaseDoc(db, COLLECTIONS.EVENTS, eventId);
      const docRef = await eventCommand('addGuest', { userId, eventId, guest: guestData });
      const newGuest: Omit<FirebaseGuest, 'id'> = {
        userId,
        eventId,
        firstName: guestData.firstName || '',
        lastName: guestData.lastName || '',
        email: guestData.email || '',
        phoneNumber: guestData.phone || '',
        status: 'pending',
        invitedAt: Timestamp.now(),
        createdAt: Timestamp.now(),
        dietaryRestrictions: guestData.dietaryRestrictions || '',
        notes: guestData.notes || '',
        plusOne: guestData.plusOne || false,
      };


      // Generate RSVP token after creating the guest
      try {
        const { NewRSVPService } = await import('./newRSVPService');
        const rsvpToken = await NewRSVPService.generateRSVPToken(
          docRef.id,
          eventId
        );

        // Update guest with the RSVP token
        await updateDoc(firebaseDoc(db, COLLECTIONS.GUESTS, docRef.id), {
          rsvpToken: rsvpToken.token,
        });

        newGuest.rsvpToken = rsvpToken.token;
      } catch (rsvpError) {
        console.warn('Failed to generate RSVP token for guest:', rsvpError);
        // Guest is still created, just without RSVP token
        newGuest.rsvpToken = undefined;
      }

      // Track analytics for guest invitation
      try {
        await AnalyticsService.trackMetric(
          userId,
          'guest_invited',
          1,
          {
            eventId,
            guestEmail: guestData.email,
            hasPlusOne: guestData.plusOne || false,
            hasDietaryRestrictions: !!guestData.dietaryRestrictions,
            hasPhone: !!guestData.phone,
          },
          eventId,
          docRef.id
        );
      } catch (analyticsError) {
        console.warn(
          'Failed to track guest invitation analytics:',
          analyticsError
        );
      }

      // Auto-create contact if not exists – każdy gość = kontakt
      if (guestData.email) {
        try {
          const { ContactService } = await import('./contactService');
          const emailExists = await ContactService.checkEmailExists(userId, guestData.email);
          if (!emailExists) {
            await ContactService.createContact(userId, {
              firstName: guestData.firstName || '',
              lastName: guestData.lastName || '',
              email: guestData.email,
              phone: guestData.phone || undefined,
              dietaryRestrictions: guestData.dietaryRestrictions || undefined,
              notes: guestData.notes || undefined,
            });
          }
        } catch (contactError) {
          console.warn('Failed to auto-create contact for guest:', contactError);
        }
      }

      const eventData = (await getDoc(eventRef)).data() as FirebaseEvent | undefined;
      return convertFirebaseGuestToGuest(
        { ...newGuest, id: docRef.id },
        eventData
      );
    } catch (error: any) {
      throw new Error(`Błąd podczas dodawania gościa: ${error.message}`);
    }
  }

  // Update guest
  static async updateGuest(
    guestId: string,
    updateData: UpdateGuestData
  ): Promise<Guest> {
    try {
      const guestRef = firebaseDoc(db, COLLECTIONS.GUESTS, guestId);
      const guestDoc = await getDoc(guestRef);
      const oldData = guestDoc.data() as FirebaseGuest | undefined;

      if (!oldData) {
        throw new Error('Gość nie istnieje');
      }

      const updateFields: Partial<FirebaseGuest> = {
        updatedAt: Timestamp.now(),
      };

      if (updateData.firstName) updateFields.firstName = updateData.firstName;
      if (updateData.lastName) updateFields.lastName = updateData.lastName;
      if (updateData.email) updateFields.email = updateData.email;
      if (updateData.phone !== undefined) {
        updateFields.phone = updateData.phone.trim();
        updateFields.phoneNumber = updateFields.phone;
      }
      if (updateData.dietaryRestrictions !== undefined)
        updateFields.dietaryRestrictions = updateData.dietaryRestrictions;
      if (updateData.notes !== undefined) updateFields.notes = updateData.notes;
      if (typeof updateData.plusOne === 'boolean' || updateData.plusOneDetails !== undefined) {
        await eventCommand('changeParty', {
          guestId, eventId: oldData.eventId,
          partyVersion: oldData.partyVersion ?? 0,
          replyVersion: oldData.replyVersion ?? 0,
          kind: (updateData.plusOne ?? oldData.plusOne) ? 'individual_with_companion' : 'individual',
          partner: updateData.plusOneDetails ?? oldData.plusOneDetails ?? null,
        });
      }
      if (updateData.status && updateData.status !== oldData.status) {
        await EventGuestService.updateGuestStatus(oldData.eventId, guestId, updateData.status);
        // Track analytics for guest response
        try {
          await AnalyticsService.trackMetric(
            oldData.userId,
            'guest_responded',
            1,
            {
              eventId: oldData.eventId,
              oldStatus: oldData.status,
              newStatus: updateData.status,
              guestEmail: oldData.email,
              responseTime: Date.now() - oldData.invitedAt.toMillis(),
            },
            oldData.eventId,
            guestId
          );
        } catch (analyticsError) {
          console.warn(
            'Failed to track guest response analytics:',
            analyticsError
          );
        }
      }

      await updateDoc(guestRef, updateFields);

      // Get updated guest with event data
      const updatedDoc = await getDoc(guestRef);
      const updatedData = updatedDoc.data() as FirebaseGuest;
      const eventDoc = await getDoc(
        firebaseDoc(db, COLLECTIONS.EVENTS, oldData.eventId)
      );
      const eventData = eventDoc.data() as FirebaseEvent | undefined;

      return convertFirebaseGuestToGuest(
        { ...updatedData, id: guestId },
        eventData
      );
    } catch (error: any) {
      throw new Error(`Błąd podczas aktualizacji gościa: ${error.message}`);
    }
  }

  // Delete guest
  static async deleteGuest(guestId: string): Promise<void> {
    try {
      const guestRef = firebaseDoc(db, COLLECTIONS.GUESTS, guestId);
      const guestDoc = await getDoc(guestRef);
      const guestData = guestDoc.data() as FirebaseGuest | undefined;

      if (!guestData) {
        throw new Error('Gość nie istnieje');
      }

      await EventGuestService.removeGuestById(guestData.eventId, guestId);
    } catch (error: any) {
      throw new Error(`Błąd podczas usuwania gościa: ${error.message}`);
    }
  }
}
