import { tr } from '../../i18n/tr';
import {
  collection,
  doc,
  getDocs,
  getDoc,
  getCountFromServer,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { httpsCallable } from './callable';
import { getFirebaseFunctions, auth } from '../../config/firebase';
import { db } from '../../config/firestore';
import { Contact, CreateContactData, UpdateContactData } from '../../types';
import { COLLECTIONS } from '../../types/firebase';
import { queryClient, queryKeys } from '../../config/queryClient';

function refreshContacts(userId: string, countChanged: boolean) {
  void queryClient.invalidateQueries({ queryKey: ['contacts', userId], refetchType: 'none' });
  if (countChanged) void queryClient.invalidateQueries({queryKey:queryKeys.dashboardContactCount(userId)});
}

export interface ContactFilters {
  search?: string;
  tags?: string[];
}

export interface ContactResult {
  contacts: Contact[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export class ContactService {
  private static readonly COLLECTION = COLLECTIONS.CONTACTS;

  // Get total contact count for user (efficient Firestore count query)
  static async getContactCount(userId: string): Promise<number> {
    const q = query(
      collection(db, this.COLLECTION),
      where('userId', '==', userId)
    );
    const snapshot = await getCountFromServer(q);
    return snapshot.data().count;
  }

  private static async save(
    action: 'create' | 'update',
    userId: string,
    data: UpdateContactData,
    contactId?: string,
    version?: number,
    samePerson?: boolean,
    keepPartner = false
  ): Promise<Contact> {
    const command = httpsCallable<
      unknown,
      {
        id: string;
        contact: CreateContactData;
        updatedAt: number;
        createdAt: number;
      }
    >(await getFirebaseFunctions(), 'contactCommand');
    const result = await command({
      action,
      userId,
      data: Object.fromEntries(
        Object.entries(data).filter(([, v]) => v !== undefined)
      ),
      contactId: contactId ?? null,
      version: version ?? null,
      ...(samePerson !== undefined && { samePerson }),
      ...(samePerson === false && {
        keepPartner,
        replacementDetails: {phone:data.phone ?? '',notes:data.notes ?? '',tags:data.tags ?? [],dietaryRestrictions:data.dietaryRestrictions ?? ''},
      }),
    });
    refreshContacts(userId, action === 'create');
    return {
      ...result.data.contact,
      id: result.data.id,
      userId,
      createdAt: new Date(result.data.createdAt),
      updatedAt: new Date(result.data.updatedAt),
    };
  }

  static async createContact(userId: string, data: CreateContactData) {
    return this.save('create', userId, data);
  }

  static async getAllContacts(userId: string): Promise<Contact[]> {
    const contacts: Contact[] = [];
    let cursor: ContactResult['lastDoc'] = null;
    do {
      const result = await this.getUserContacts(
        userId,
        {},
        500,
        cursor ?? undefined
      );
      contacts.push(...result.contacts);
      cursor = result.hasMore ? result.lastDoc : null;
    } while (cursor);
    return contacts;
  }

  static async getUserContacts(
    userId: string,
    filters: ContactFilters = {},
    pageSize: number = 10,
    lastDocument?: QueryDocumentSnapshot<DocumentData>
  ): Promise<ContactResult> {
    try {
      let q = query(
        collection(db, this.COLLECTION),
        where('userId', '==', userId),
        orderBy('firstName'),
        limit(pageSize + 1)
      );

      if (lastDocument) {
        q = query(q, startAfter(lastDocument));
      }

      const querySnapshot = await getDocs(q);
      const docs = querySnapshot.docs;

      const hasMore = docs.length > pageSize;
      const contactDocs = hasMore ? docs.slice(0, pageSize) : docs;

      let contacts = contactDocs.map(doc => ({
        id: doc.id,
        ...doc.data(),
        createdAt: doc.data().createdAt?.toDate() || new Date(),
        updatedAt: doc.data().updatedAt?.toDate(),
      })) as Contact[];

      // Apply client-side filtering for search
      if (filters.search) {
        const searchTerm = filters.search.toLowerCase();
        contacts = contacts.filter(
          contact =>
            contact.firstName.toLowerCase().includes(searchTerm) ||
            contact.lastName.toLowerCase().includes(searchTerm) ||
            contact.email.toLowerCase().includes(searchTerm)
        );
      }

      return {
        contacts,
        lastDoc: hasMore ? contactDocs[contactDocs.length - 1] : null,
        hasMore,
      };
    } catch (error: any) {
      throw new Error(tr('Błąd podczas pobierania kontaktów: ') + error.message);
    }
  }

  static async getContact(contactId: string): Promise<Contact | null> {
    try {
      const docRef = doc(db, this.COLLECTION, contactId);
      const docSnap = await getDoc(docRef);

      if (docSnap.exists()) {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          ...data,
          createdAt: data.createdAt?.toDate() || new Date(),
          updatedAt: data.updatedAt?.toDate(),
        } as Contact;
      }

      return null;
    } catch (error: any) {
      throw new Error(tr('Błąd podczas pobierania kontaktu: ') + error.message);
    }
  }

  static async updateContact(
    contactId: string,
    data: UpdateContactData,
    version?: number,
    samePerson?: boolean,
    keepPartner = false
  ) {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error(tr('Zaloguj się ponownie.'));
    return this.save('update', uid, data, contactId, version, samePerson, keepPartner);
  }

  static async deleteContact(contactId: string, version?: number) {
    const uid = auth.currentUser?.uid;
    const command = httpsCallable(
      await getFirebaseFunctions(),
      'contactCommand'
    );
    await command({ action: 'delete', contactId, version: version ?? null });
    if (uid) refreshContacts(uid, true);
  }

  static async checkEmailExists(
    userId: string,
    email: string,
    excludeId?: string
  ): Promise<boolean> {
    try {
      const q = query(
        collection(db, this.COLLECTION),
        where('userId', '==', userId),
        where('email', '==', email)
      );

      const querySnapshot = await getDocs(q);

      if (excludeId) {
        return querySnapshot.docs.some(doc => doc.id !== excludeId);
      }

      return !querySnapshot.empty;
    } catch (error: any) {
      throw new Error(tr('Błąd podczas sprawdzania emaila: ') + error.message);
    }
  }
}
