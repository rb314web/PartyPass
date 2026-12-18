// services/firebase/authService.ts
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  updateProfile,
  updatePassword,
  deleteUser,
  onAuthStateChanged,
  sendEmailVerification,
  reauthenticateWithCredential,
  EmailAuthProvider,
  GoogleAuthProvider,
  signInWithPopup,
  browserPopupRedirectResolver,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
} from 'firebase/auth';
import { auth, getFirebaseStorage } from '../../config/firebase';
import { FirebaseUser as AppUser, COLLECTIONS } from '../../types/firebase';
import { User } from '../../types';

export interface AuthError {
  code: string;
  message: string;
}

export interface RegisterData {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  planType: 'starter' | 'pro' | 'enterprise';
}

export interface UpdateProfileData {
  firstName?: string;
  lastName?: string;
  phoneNumber?: string;
  company?: string;
  website?: string;
  bio?: string;
  timezone?: string;
  language?: 'pl' | 'en' | 'de' | 'fr';
  avatar?: File;
}

/**
 * AuthService jest w paczce startowej (AuthProvider), a niezalogowany gość strony
 * głównej nie potrzebuje Firestore. SDK (~60 kB gzip) ładujemy więc dopiero
 * w metodach, które czytają/zapisują profil.
 */
const loadFirestore = async () => {
  const [firestore, { db }] = await Promise.all([
    import('firebase/firestore'),
    import('../../config/firestore'),
  ]);
  return { ...firestore, db };
};

export class AuthService {
  // Register new user
  static async register(userData: RegisterData): Promise<User> {
    try {
      const { doc, setDoc, Timestamp, db } = await loadFirestore();

      // Create Firebase Auth user
      const userCredential = await createUserWithEmailAndPassword(
        auth,
        userData.email,
        userData.password
      );

      const firebaseUser = userCredential.user;

      // Create user profile in Firestore
      const userProfile: Omit<AppUser, 'uid'> = {
        email: userData.email,
        firstName: userData.firstName,
        lastName: userData.lastName,
        planType: userData.planType,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
        isEmailVerified: false,
        lastLoginAt: Timestamp.now(),
        preferences: {
          notifications: {
            email: true,
            push: true,
            sms: false,
          },
          theme: 'light',
          language: 'pl',
        },
      };

      await setDoc(doc(db, COLLECTIONS.USERS, firebaseUser.uid), userProfile);

      // Send email verification
      await sendEmailVerification(firebaseUser);

      // Return user data
      return this.convertFirebaseUserToUser(firebaseUser.uid, userProfile);
    } catch (error: any) {
      throw this.handleAuthError(error);
    }
  }

  // Login user
  static async login(
    email: string,
    password: string,
    rememberMe = true
  ): Promise<User> {
    try {
      const { doc, getDoc, updateDoc, Timestamp, db } = await loadFirestore();

      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );

      const userCredential = await signInWithEmailAndPassword(
        auth,
        email,
        password
      );
      const firebaseUser = userCredential.user;

      // Get user profile from Firestore
      const userDoc = await getDoc(
        doc(db, COLLECTIONS.USERS, firebaseUser.uid)
      );

      if (!userDoc.exists()) {
        throw new Error('Profil użytkownika nie został znaleziony');
      }

      const userData = userDoc.data() as Omit<AppUser, 'uid'>;

      // Update last login
      await updateDoc(doc(db, COLLECTIONS.USERS, firebaseUser.uid), {
        lastLoginAt: Timestamp.now(),
      });

      return this.convertFirebaseUserToUser(firebaseUser.uid, userData);
    } catch (error: any) {
      throw this.handleAuthError(error);
    }
  }

  // Login / register with Google
  static async loginWithGoogle(options?: {
    planType?: 'starter' | 'pro' | 'enterprise';
    rememberMe?: boolean;
  }): Promise<User> {
    try {
      const { doc, getDoc, setDoc, updateDoc, Timestamp, db } = await loadFirestore();

      await setPersistence(
        auth,
        options?.rememberMe === false
          ? browserSessionPersistence
          : browserLocalPersistence
      );

      const provider = new GoogleAuthProvider();
      // Resolver ładowany dopiero tutaj — `auth` jest inicjalizowany bez niego (config/firebase).
      const result = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
      const firebaseUser = result.user;

      // Get or create user profile in Firestore
      const userDoc = await getDoc(
        doc(db, COLLECTIONS.USERS, firebaseUser.uid)
      );
      let userData: Omit<AppUser, 'uid'>;
      if (!userDoc.exists()) {
        // Create new profile
        userData = {
          email: firebaseUser.email || '',
          firstName: firebaseUser.displayName?.split(' ')[0] || '',
          lastName:
            firebaseUser.displayName?.split(' ').slice(1).join(' ') || '',
          planType: options?.planType ?? 'starter',
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
          isEmailVerified: firebaseUser.emailVerified,
          lastLoginAt: Timestamp.now(),
          preferences: {
            notifications: { email: true, push: true, sms: false },
            theme: 'light',
            language: 'pl',
          },
          avatar: firebaseUser.photoURL || '',
        };
        await setDoc(doc(db, COLLECTIONS.USERS, firebaseUser.uid), userData);
      } else {
        userData = userDoc.data() as Omit<AppUser, 'uid'>;
        await updateDoc(doc(db, COLLECTIONS.USERS, firebaseUser.uid), {
          lastLoginAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });
      }
      return this.convertFirebaseUserToUser(firebaseUser.uid, userData);
    } catch (error: any) {
      throw this.handleAuthError(error);
    }
  }

  // Logout user
  static async logout(): Promise<void> {
    try {
      await signOut(auth);
    } catch (error: any) {
      throw this.handleAuthError(error);
    }
  }

  // Get current user
  static async getCurrentUser(): Promise<User | null> {
    try {
      const firebaseUser = auth.currentUser;
      if (!firebaseUser) return null;

      const { doc, getDoc, db } = await loadFirestore();

      const userDoc = await getDoc(
        doc(db, COLLECTIONS.USERS, firebaseUser.uid)
      );

      if (!userDoc.exists()) {
        return null;
      }

      const userData = userDoc.data() as Omit<AppUser, 'uid'>;
      return this.convertFirebaseUserToUser(firebaseUser.uid, userData);
    } catch (error: any) {
      console.error('Error getting current user:', error);
      return null;
    }
  }

  // Update user profile
  static async updateProfile(
    userId: string,
    data: UpdateProfileData
  ): Promise<User> {
    try {
      const { doc, getDoc, updateDoc, Timestamp, db } = await loadFirestore();
      const userRef = doc(db, COLLECTIONS.USERS, userId);
      const existingSnap = await getDoc(userRef);
      const existingData = existingSnap.exists()
        ? (existingSnap.data() as Omit<AppUser, 'uid'>)
        : null;

      const updateData: Record<string, unknown> = {
        updatedAt: Timestamp.now(),
      };

      if (data.firstName !== undefined) updateData.firstName = data.firstName.trim();
      if (data.lastName !== undefined) updateData.lastName = data.lastName.trim();
      if (data.phoneNumber !== undefined) {
        updateData.phoneNumber = data.phoneNumber.trim();
      }
      if (data.company !== undefined) updateData.company = data.company.trim();
      if (data.website !== undefined) updateData.website = data.website.trim();
      if (data.bio !== undefined) updateData.bio = data.bio.trim();

      if (data.language !== undefined || data.timezone !== undefined) {
        const currentPrefs = existingData?.preferences ?? {
          notifications: { email: true, push: true, sms: false },
          theme: 'light' as const,
          language: 'pl' as const,
        };
        updateData.preferences = {
          ...currentPrefs,
          ...(data.language !== undefined && { language: data.language }),
          ...(data.timezone !== undefined && { timezone: data.timezone }),
        };
      }

      // Handle avatar upload
      if (data.avatar) {
        const [{ ref, uploadBytes, getDownloadURL }, storage] = await Promise.all([
          import('firebase/storage'),
          getFirebaseStorage(),
        ]);
        const avatarRef = ref(
          storage,
          `avatars/${userId}/${Date.now()}_${data.avatar.name}`
        );
        await uploadBytes(avatarRef, data.avatar);
        const avatarUrl = await getDownloadURL(avatarRef);
        updateData.avatar = avatarUrl;
      }

      await updateDoc(userRef, updateData);

      // Update Firebase Auth profile
      const firebaseUser = auth.currentUser;
      if (firebaseUser) {
        const authUpdateData: { displayName?: string } = {};
        if (data.firstName !== undefined || data.lastName !== undefined) {
          const firstName =
            data.firstName !== undefined
              ? data.firstName.trim()
              : existingData?.firstName ?? '';
          const lastName =
            data.lastName !== undefined
              ? data.lastName.trim()
              : existingData?.lastName ?? '';
          authUpdateData.displayName = `${firstName} ${lastName}`.trim();
        }
        if (authUpdateData.displayName) {
          await updateProfile(firebaseUser, authUpdateData);
        }
      }

      // Get updated user data
      const userDoc = await getDoc(userRef);
      const userData = userDoc.data() as Omit<AppUser, 'uid'>;

      return this.convertFirebaseUserToUser(userId, userData);
    } catch (error: any) {
      throw this.handleAuthError(error);
    }
  }

  // Change password
  static async changePassword(
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    try {
      const firebaseUser = auth.currentUser;
      if (!firebaseUser || !firebaseUser.email) {
        throw new Error('Użytkownik nie jest zalogowany');
      }

      // Re-authenticate user
      const credential = EmailAuthProvider.credential(
        firebaseUser.email,
        currentPassword
      );
      await reauthenticateWithCredential(firebaseUser, credential);

      // Update password
      await updatePassword(firebaseUser, newPassword);
    } catch (error: any) {
      throw this.handleAuthError(error);
    }
  }

  // Reset password
  static async resetPassword(email: string): Promise<void> {
    try {
      await sendPasswordResetEmail(auth, email);
    } catch (error: any) {
      throw this.handleAuthError(error);
    }
  }

  // Delete account
  static async deleteAccount(password: string): Promise<void> {
    try {
      const firebaseUser = auth.currentUser;
      if (!firebaseUser || !firebaseUser.email) {
        throw new Error('Użytkownik nie jest zalogowany');
      }

      // Re-authenticate user
      const credential = EmailAuthProvider.credential(
        firebaseUser.email,
        password
      );
      await reauthenticateWithCredential(firebaseUser, credential);

      // Delete all user-related data from Firestore
      await this.deleteUserData(firebaseUser.uid);

      // Delete user from Firebase Auth
      await deleteUser(firebaseUser);
    } catch (error: any) {
      throw this.handleAuthError(error);
    }
  }

  // Delete all user data from Firestore
  private static async deleteUserData(userId: string): Promise<void> {
    try {
      const { doc, deleteDoc, getDocs, query, where, collection, db } = await loadFirestore();

      await deleteDoc(doc(db, COLLECTIONS.USERS, userId));

      // Get all user's events
      const eventsQuery = query(
        collection(db, COLLECTIONS.EVENTS),
        where('userId', '==', userId)
      );
      const eventsSnapshot = await getDocs(eventsQuery);

      // Delete each event and its guests
      for (const eventDoc of eventsSnapshot.docs) {
        const eventId = eventDoc.id;

        // Delete event's guests
        const guestsQuery = query(
          collection(db, COLLECTIONS.GUESTS),
          where('eventId', '==', eventId)
        );
        const guestsSnapshot = await getDocs(guestsQuery);

        for (const guestDoc of guestsSnapshot.docs) {
          await deleteDoc(doc(db, COLLECTIONS.GUESTS, guestDoc.id));
        }

        // Delete the event
        await deleteDoc(doc(db, COLLECTIONS.EVENTS, eventId));
      }

      // Delete user's activities
      const activitiesQuery = query(
        collection(db, COLLECTIONS.ACTIVITIES),
        where('userId', '==', userId)
      );
      const activitiesSnapshot = await getDocs(activitiesQuery);

      for (const activityDoc of activitiesSnapshot.docs) {
        await deleteDoc(doc(db, COLLECTIONS.ACTIVITIES, activityDoc.id));
      }

      // Delete user's notifications
      const notificationsQuery = query(
        collection(db, COLLECTIONS.NOTIFICATIONS),
        where('userId', '==', userId)
      );
      const notificationsSnapshot = await getDocs(notificationsQuery);

      for (const notificationDoc of notificationsSnapshot.docs) {
        await deleteDoc(doc(db, COLLECTIONS.NOTIFICATIONS, notificationDoc.id));
      }

      // Delete user's analytics
      const analyticsQuery = query(
        collection(db, COLLECTIONS.ANALYTICS),
        where('userId', '==', userId)
      );
      const analyticsSnapshot = await getDocs(analyticsQuery);

      for (const analyticsDoc of analyticsSnapshot.docs) {
        await deleteDoc(doc(db, COLLECTIONS.ANALYTICS, analyticsDoc.id));
      }

      // Delete user's avatar from storage if exists
      try {
        const [{ ref, deleteObject }, storage] = await Promise.all([
          import('firebase/storage'),
          getFirebaseStorage(),
        ]);
        const avatarRef = ref(storage, `avatars/${userId}`);
        await deleteObject(avatarRef);
      } catch (error) {
        // Avatar might not exist, ignore error
        console.log('No avatar to delete or error deleting avatar:', error);
      }
    } catch (error) {
      console.error('Error deleting user data:', error);
      throw error;
    }
  }

  // Auth state listener
  static onAuthStateChanged(callback: (user: User | null) => void): () => void {
    return onAuthStateChanged(auth, async firebaseUser => {
      if (firebaseUser) {
        try {
          const user = await this.getCurrentUser();
          callback(user);
        } catch (error) {
          console.error('Error getting user data:', error);
          callback(null);
        }
      } else {
        callback(null);
      }
    });
  }

  // Convert Firebase user to app user
  private static convertFirebaseUserToUser(
    uid: string,
    firebaseUser: Omit<AppUser, 'uid'>
  ): User {
    return {
      id: uid,
      email: firebaseUser.email,
      firstName: firebaseUser.firstName,
      lastName: firebaseUser.lastName,
      planType: firebaseUser.planType,
      createdAt: firebaseUser.createdAt.toDate(),
      avatar: firebaseUser.avatar,
      phoneNumber: firebaseUser.phoneNumber,
      company: firebaseUser.company,
      website: firebaseUser.website,
      bio: firebaseUser.bio,
      timezone: firebaseUser.preferences?.timezone,
      language: firebaseUser.preferences?.language,
    };
  }

  // Handle Firebase auth errors
  private static handleAuthError(error: any): AuthError {
    let message = 'Wystąpił nieoczekiwany błąd';

    switch (error.code) {
      case 'auth/user-not-found':
        message = 'Użytkownik z tym adresem email nie istnieje';
        break;
      case 'auth/wrong-password':
        message = 'Nieprawidłowe hasło';
        break;
      case 'auth/email-already-in-use':
        message = 'Użytkownik z tym adresem email już istnieje';
        break;
      case 'auth/weak-password':
        message = 'Hasło jest zbyt słabe';
        break;
      case 'auth/invalid-email':
        message = 'Nieprawidłowy adres email';
        break;
      case 'auth/too-many-requests':
        message = 'Zbyt wiele prób logowania. Spróbuj ponownie później';
        break;
      case 'auth/network-request-failed':
        message = 'Błąd połączenia z siecią';
        break;
      default:
        message = error.message || message;
    }

    return {
      code: error.code || 'unknown',
      message,
    };
  }
}
