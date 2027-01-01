import { tr } from '../../i18n/tr';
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
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  EmailAuthProvider,
  GoogleAuthProvider,
  signInWithPopup,
  browserPopupRedirectResolver,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  type User as AuthAccount,
} from 'firebase/auth';
import { auth, getFirebaseStorage } from '../../config/firebase';
import { FirebaseUser as AppUser, COLLECTIONS } from '../../types/firebase';
import { User } from '../../types';
import { sendVerificationEmail, setAuthEmailLanguage } from './emailVerification';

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
  showOnboarding?: boolean;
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

type Profile = Omit<AppUser, 'uid'>;

function newProfile(
  now: Profile['createdAt'],
  data: Pick<Profile, 'email' | 'firstName' | 'lastName'> & Partial<Profile>
): Profile {
  return {
    planType: 'starter',
    showOnboarding: true,
    requestedPlan: 'starter',
    createdAt: now,
    updatedAt: now,
    isEmailVerified: false,
    lastLoginAt: now,
    preferences: {
      notifications: { email: true, push: true, sms: false },
      theme: 'light',
      language: 'pl',
    },
    ...data,
  };
}

function profileFromAccount(account: AuthAccount, now: Profile['createdAt']) {
  const [firstName = '', ...rest] = (account.displayName ?? '').split(' ');
  return newProfile(now, {
    email: account.email ?? '',
    firstName,
    lastName: rest.join(' '),
    isEmailVerified: account.emailVerified,
  });
}

// Przy włączonej ochronie adresów Firebase nie rozróżnia złego hasła od braku konta.
// Zalogowana osoba potwierdza tylko hasło, więc komunikat może być konkretny.
function reauthError(error: any) {
  return ['auth/invalid-credential', 'auth/invalid-login-credentials'].includes(error?.code)
    ? { code: 'auth/wrong-password' }
    : error;
}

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
      const userProfile = newProfile(Timestamp.now(), {
        email: firebaseUser.email ?? userData.email,
        firstName: userData.firstName,
        lastName: userData.lastName,
        requestedPlan: userData.planType,
      });

      await setDoc(doc(db, COLLECTIONS.USERS, firebaseUser.uid), userProfile);

      // Konto i profil już istnieją, więc brak tej wiadomości nie może wyglądać jak
      // nieudana rejestracja. Link wysyłamy ponownie przy pierwszej wysyłce zaproszeń.
      await sendVerificationEmail(firebaseUser).catch(error =>
        console.warn('Nie wysłano wiadomości weryfikacyjnej:', error?.code)
      );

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
      const { doc, getDoc, setDoc, updateDoc, Timestamp, db } = await loadFirestore();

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
        // Przerwana rejestracja zostawia konto bez profilu. Uzupełnij go,
        // bo ponowna rejestracja na ten sam adres nie jest możliwa.
        const profile = profileFromAccount(firebaseUser, Timestamp.now());
        await setDoc(doc(db, COLLECTIONS.USERS, firebaseUser.uid), profile);
        return this.convertFirebaseUserToUser(firebaseUser.uid, profile);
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
          ...profileFromAccount(firebaseUser, Timestamp.now()),
          requestedPlan: options?.planType ?? 'starter',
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

      if (data.showOnboarding !== undefined) updateData.showOnboarding = data.showOnboarding;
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
        throw new Error(tr('Użytkownik nie jest zalogowany'));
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
      throw this.handleAuthError(reauthError(error));
    }
  }

  // Reset password
  static async resetPassword(email: string): Promise<void> {
    try {
      setAuthEmailLanguage();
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
        throw new Error(tr('Użytkownik nie jest zalogowany'));
      }

      if (firebaseUser.providerData.some(provider => provider.providerId === 'password')) {
        await reauthenticateWithCredential(firebaseUser, EmailAuthProvider.credential(firebaseUser.email, password));
      } else {
        await reauthenticateWithPopup(firebaseUser, new GoogleAuthProvider(), browserPopupRedirectResolver);
      }
      // cleanupDeletedAccount usuwa dane po potwierdzonym usunięciu konta Auth.
      await deleteUser(firebaseUser);
    } catch (error: any) {
      throw this.handleAuthError(reauthError(error));
    }
  }

  // Auth state listener
  static onAuthStateChanged(callback: (user: User | null) => void): () => void {
    let revision = 0;
    let stopProfile: (() => void) | undefined;
    const stopAuth = onAuthStateChanged(auth, async firebaseUser => {
      const current = ++revision;
      stopProfile?.();
      stopProfile = undefined;
      if (!firebaseUser) {
        callback(null);
        return;
      }
      const uid = firebaseUser.uid;
      const fail = (error: unknown) => {
        if (revision !== current) return;
        console.error('Error getting user data:', error);
        callback(null);
      };
      try {
        const { db, doc, onSnapshot } = await loadFirestore();
        if (revision !== current) return;
        stopProfile = onSnapshot(doc(db, COLLECTIONS.USERS, uid), { includeMetadataChanges: true }, snapshot => {
          if (revision !== current || snapshot.metadata.hasPendingWrites) return;
          const data = snapshot.data() as Omit<AppUser, 'uid'> | undefined;
          if (!data && snapshot.metadata.fromCache) return;
          callback(data ? this.convertFirebaseUserToUser(uid, data) : null);
        }, fail);
      } catch (error) {
        fail(error);
      }
    });
    return () => {
      revision++;
      stopProfile?.();
      stopAuth();
    };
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
      paidUntil: firebaseUser.paidUntil?.toDate(),
      requestedPlan: firebaseUser.requestedPlan,
      showOnboarding: firebaseUser.showOnboarding,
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
    let message = tr('Wystąpił nieoczekiwany błąd');

    switch (error.code) {
      case 'auth/internal-error':
        message = tr('Nie udało się połączyć z usługą logowania. Spróbuj ponownie za chwilę.');
        break;
      case 'auth/auth-domain-config-required':
      case 'auth/unauthorized-domain':
      case 'auth/operation-not-allowed':
        message = tr('Ta metoda logowania jest niedostępna. Spróbuj zalogować się przez e-mail.');
        break;
      case 'auth/popup-blocked':
        message = tr('Zezwól na wyskakujące okna dla tej strony i spróbuj ponownie.');
        break;
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request':
        message = tr('Logowanie przez Google zostało anulowane.');
        break;
      case 'auth/user-not-found':
        message = tr('Użytkownik z tym adresem email nie istnieje');
        break;
      case 'auth/invalid-credential':
      case 'auth/invalid-login-credentials':
        message = tr('Nieprawidłowy adres e-mail lub hasło');
        break;
      case 'auth/user-disabled':
        message = tr('To konto zostało zablokowane. Skontaktuj się z nami.');
        break;
      case 'auth/requires-recent-login':
        message = tr('Zaloguj się ponownie, aby potwierdzić tę zmianę.');
        break;
      case 'auth/wrong-password':
        message = tr('Nieprawidłowe hasło');
        break;
      case 'auth/email-already-in-use':
        message = tr('Użytkownik z tym adresem email już istnieje');
        break;
      case 'auth/weak-password':
        message = tr('Hasło jest zbyt słabe');
        break;
      case 'auth/invalid-email':
        message = tr('Nieprawidłowy adres email');
        break;
      case 'auth/too-many-requests':
        message = tr('Zbyt wiele prób logowania. Spróbuj ponownie później');
        break;
      case 'auth/network-request-failed':
        message = tr('Błąd połączenia z siecią');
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
