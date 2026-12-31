import { tr } from '../i18n/tr';
// hooks/useAuth.tsx
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  ReactNode,
} from 'react';
import { User } from '../types';
import { AuthService, AuthError, type UpdateProfileData } from '../services/firebase/authService';

interface AuthContextType {
  user: User | null;
  login: (
    email: string,
    password: string,
    rememberMe?: boolean
  ) => Promise<void>;
  register: (userData: RegisterData) => Promise<void>;
  logout: () => void;
  loading: boolean;
  /** Pierwszy odczyt sesji. Operacje na koncie nie mogą odmontować formularza. */
  initializing: boolean;
  error: string | null;
  clearError: () => void;
  updateProfile: (data: UpdateProfileData) => Promise<void>;
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  loginWithGoogle: (options?: {
    planType?: 'starter' | 'pro' | 'enterprise';
    rememberMe?: boolean;
  }) => Promise<void>;
}

interface RegisterData {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  planType: 'starter' | 'pro' | 'enterprise';
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [initializing, setInitializing] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const end = user?.paidUntil?.getTime();
    if (!user || user.planType === 'starter' || !end) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      const remaining = end - Date.now();
      if (remaining > 0) timer = setTimeout(check, Math.min(remaining, 2147483647));
      else setUser(current => current === user ? { ...user, planType: 'starter' } : current);
    };
    check();
    window.addEventListener('focus', check);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', check);
    };
  }, [user]);

  // Initialize auth state with Firebase
  useEffect(() => {
    const unsubscribe = AuthService.onAuthStateChanged(user => {
      setUser(user);
      setLoading(false);
      setInitializing(false);
    });

    return unsubscribe;
  }, []);

  const login = async (
    email: string,
    password: string,
    rememberMe = true
  ): Promise<void> => {
    setLoading(true);
    setError(null);

    try {
      const user = await AuthService.login(email, password, rememberMe);
      setUser(user);
    } catch (err) {
      const authError = err as AuthError;
      setError(authError.message);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const register = async (userData: RegisterData): Promise<void> => {
    setLoading(true);
    setError(null);

    try {
      const user = await AuthService.register(userData);
      setUser(user);
    } catch (err) {
      const authError = err as AuthError;
      setError(authError.message);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    setLoading(true);
    try {
      await AuthService.logout();
      setUser(null);
      setError(null);
    } catch (err) {
      const authError = err as AuthError;
      setError(authError.message);
    } finally {
      setLoading(false);
    }
  };

  const updateProfile = async (data: UpdateProfileData): Promise<void> => {
    if (!user) {
      throw new Error(tr('Użytkownik nie jest zalogowany'));
    }

    setError(null);

    try {
      const updatedUser = await AuthService.updateProfile(user.id, data);
      setUser(updatedUser);
    } catch (err) {
      const authError = err as AuthError;
      setError(authError.message);
      throw err;
    }
  };

  const changePassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<void> => {
    setLoading(true);
    setError(null);

    try {
      await AuthService.changePassword(currentPassword, newPassword);
    } catch (err) {
      const authError = err as AuthError;
      setError(authError.message);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const resetPassword = async (email: string): Promise<void> => {
    setLoading(true);
    setError(null);

    try {
      await AuthService.resetPassword(email);
    } catch (err) {
      const authError = err as AuthError;
      setError(authError.message);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const deleteAccount = async (password: string): Promise<void> => {
    setLoading(true);
    setError(null);

    try {
      await AuthService.deleteAccount(password);
      setUser(null);
    } catch (err) {
      const authError = err as AuthError;
      setError(authError.message);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const loginWithGoogle = async (options?: {
    planType?: 'starter' | 'pro' | 'enterprise';
    rememberMe?: boolean;
  }): Promise<void> => {
    setLoading(true);
    setError(null);

    try {
      const user = await AuthService.loginWithGoogle(options);
      setUser(user);
    } catch (err) {
      const authError = err as AuthError;
      setError(authError.message);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const clearError = () => setError(null);

  return (
    <AuthContext.Provider
      value={{
        user,
        login,
        register,
        logout,
        loading,
        initializing,
        error,
        clearError,
        updateProfile,
        changePassword,
        resetPassword,
        deleteAccount,
        loginWithGoogle,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
