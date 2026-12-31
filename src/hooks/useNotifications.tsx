// hooks/useNotifications.tsx
import { useState, useEffect, useCallback } from 'react';
import {
  notificationService,
  Notification,
} from '../services/notificationService';
import { useAuth } from './useAuth';

interface UseNotificationsReturn {
  notifications: Notification[];
  unreadCount: number;
  loading: boolean;
  loadFailed: boolean;
  actionFailed: boolean;
  retry: () => void;
  markAsRead: (notificationId: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  deleteNotification: (notificationId: string) => Promise<void>;
  refresh: () => Promise<void>;
}

export const useNotifications = (limit = 20): UseNotificationsReturn => {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Real-time subscription to notifications
  useEffect(() => {
    if (!user?.id) {
      setNotifications([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadFailed(false);

    const unsubscribe = notificationService.subscribeToNotifications(
      user.id,
      newNotifications => {
        setNotifications(newNotifications);
        setLoading(false);
      },
      limit,
      () => {
        setLoadFailed(true);
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [user?.id, limit, attempt]);

  // Clean up expired notifications periodically
  useEffect(() => {
    if (!user?.id) return;
    const userId = user.id;
    const cleanup = () => void notificationService.deleteExpired(userId);
    cleanup();
    const cleanupInterval = setInterval(cleanup, 60 * 60 * 1000); // Every hour

    return () => clearInterval(cleanupInterval);
  }, [user?.id]);

  const unreadCount = notifications.filter(n => !n.read).length;

  const markAsRead = useCallback(async (notificationId: string) => {
    setActionFailed(false);
    try {
      await notificationService.markAsRead(notificationId);

      // Optimistically update local state
      setNotifications(prev =>
        prev.map(n => (n.id === notificationId ? { ...n, read: true } : n))
      );
    } catch (error) {
      setActionFailed(true);
      console.error('Error marking notification as read:', error);
    }
  }, []);

  const markAllAsRead = useCallback(async () => {
    if (!user?.id) return;
    setActionFailed(false);

    try {
      await notificationService.markAllAsRead(user.id);

      // Optimistically update local state
      setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    } catch (error) {
      setActionFailed(true);
      console.error('Error marking all notifications as read:', error);
    }
  }, [user?.id]);

  const deleteNotification = useCallback(async (notificationId: string) => {
    try {
      await notificationService.delete(notificationId);

      // Optimistically update local state
      setNotifications(prev => prev.filter(n => n.id !== notificationId));
    } catch (error) {
      console.error('Error deleting notification:', error);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!user?.id) return;

    try {
      setLoading(true);
      const newNotifications = await notificationService.getNotifications(
        user.id,
        limit
      );
      setNotifications(newNotifications);
    } catch (error) {
      console.error('Error refreshing notifications:', error);
    } finally {
      setLoading(false);
    }
  }, [user?.id, limit]);

  return {
    notifications,
    unreadCount,
    loading,
    loadFailed,
    actionFailed,
    retry: () => setAttempt(n => n + 1),
    markAsRead,
    markAllAsRead,
    deleteNotification,
    refresh,
  };
};
