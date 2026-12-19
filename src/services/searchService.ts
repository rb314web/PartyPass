// services/searchService.ts
import { EventService } from './firebase/eventService';
import { ContactService } from './firebase/contactService';
import { Event, Contact } from '../types';

export interface SearchResult {
  type: 'event' | 'contact' | 'activity';
  id: string;
  title: string;
  subtitle: string;
  description?: string;
  url: string;
  score: number; // Relevance score for ranking
  metadata?: Record<string, any>;
}

export interface SearchFilters {
  types?: ('event' | 'contact' | 'activity')[];
  dateFrom?: Date;
  dateTo?: Date;
  status?: string;
  limit?: number;
}

interface Source<T> {
  key: string;
  expires: number;
  data: Promise<T[]>;
}

class SearchService {
  private static events?: Source<Event>;
  private static contacts?: Source<Contact>;

  static clearCache(): void {
    this.events = undefined;
    this.contacts = undefined;
  }

  private static async loadEvents(userId: string, filters: SearchFilters) {
    const events: Event[] = [];
    let cursor: Parameters<typeof EventService.getUserEvents>[3];
    do {
      const page = await EventService.getUserEvents(
        userId,
        {
          status: filters.status as Event['status'],
          dateFrom: filters.dateFrom,
          dateTo: filters.dateTo,
        },
        100,
        cursor
      );
      events.push(...page.events);
      cursor = page.hasMore ? (page.lastDoc ?? undefined) : undefined;
    } while (cursor);
    return events;
  }

  static async search(
    userId: string,
    query: string,
    filters: SearchFilters = {}
  ): Promise<SearchResult[]> {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    const { types = ['event', 'contact'], limit = 100 } = filters;
    const now = Date.now();
    const expires = now + 60000;
    const eventKey = JSON.stringify([
      userId,
      filters.status,
      filters.dateFrom,
      filters.dateTo,
    ]);
    // Ponowne wpisanie tekstu lub zmiana limitu nie pobiera ponownie tych samych stron.
    if (
      types.includes('event') &&
      (this.events?.key !== eventKey || this.events.expires <= now)
    ) {
      this.events = {
        key: eventKey,
        expires,
        data: this.loadEvents(userId, filters),
      };
    }
    if (
      types.includes('contact') &&
      (this.contacts?.key !== userId || this.contacts.expires <= now)
    ) {
      this.contacts = {
        key: userId,
        expires,
        data: ContactService.getAllContacts(userId),
      };
    }
    const eventSource = types.includes('event') ? this.events : undefined;
    const contactSource = types.includes('contact') ? this.contacts : undefined;
    try {
      const [events, contacts] = await Promise.all([
        eventSource?.data ?? [],
        contactSource?.data ?? [],
      ]);
      const results: SearchResult[] = [];
      for (const event of events) {
        if (
          [event.title, event.description, event.location].some(value =>
            value?.toLowerCase().includes(term)
          )
        )
          results.push(this.eventToSearchResult(event, term));
      }
      for (const contact of contacts) {
        if (
          [
            contact.firstName + ' ' + contact.lastName,
            contact.email,
            contact.phone,
          ].some(value => value?.toLowerCase().includes(term))
        )
          results.push(this.contactToSearchResult(contact, term));
      }
      return results.sort((a, b) => b.score - a.score).slice(0, limit);
    } catch (error) {
      if (this.events === eventSource) this.events = undefined;
      if (this.contacts === contactSource) this.contacts = undefined;
      throw error;
    }
  }

  // Convert event to search result
  private static eventToSearchResult(
    event: Event,
    query: string
  ): SearchResult {
    const queryLower = query.toLowerCase();
    let score = 0;

    // Calculate relevance score
    if (event.title.toLowerCase().includes(queryLower)) score += 10;
    if (event.description?.toLowerCase().includes(queryLower)) score += 5;
    if (event.location?.toLowerCase().includes(queryLower)) score += 3;

    // Boost recent events
    const daysSinceCreated =
      (Date.now() - event.createdAt.getTime()) / (1000 * 60 * 60 * 24);
    if (daysSinceCreated < 30) score += 2;

    // Boost active events
    if (event.status === 'active') score += 3;

    return {
      type: 'event',
      id: event.id,
      title: event.title,
      subtitle: `${event.location} • ${event.date.toLocaleDateString('pl-PL')}`,
      description: event.description,
      url: `/dashboard/events/${event.id}`,
      score,
      metadata: {
        status: event.status,
        guestCount: event.guestCount,
        date: event.date.toISOString(),
      },
    };
  }

  // Convert contact to search result
  private static contactToSearchResult(
    contact: Contact,
    query: string
  ): SearchResult {
    const queryLower = query.toLowerCase();
    let score = 0;

    // Calculate relevance score
    const fullName = `${contact.firstName} ${contact.lastName}`.toLowerCase();
    if (fullName.includes(queryLower)) score += 10;
    if (contact.email?.toLowerCase().includes(queryLower)) score += 8;
    if (contact.phone?.toLowerCase().includes(queryLower)) score += 6;

    // Boost recent contacts
    const daysSinceCreated =
      (Date.now() - contact.createdAt.getTime()) / (1000 * 60 * 60 * 24);
    if (daysSinceCreated < 30) score += 2;

    return {
      type: 'contact',
      id: contact.id,
      title: `${contact.firstName} ${contact.lastName}`,
      subtitle: contact.email,
      description: contact.notes,
      url: `/dashboard/contacts`,
      score,
      metadata: {
        phone: contact.phone,
        tags: contact.tags,
        createdAt: contact.createdAt.toISOString(),
        contactId: contact.id, // Store contact ID for opening modal
      },
    };
  }

  // Get search suggestions based on partial query
  static async getSuggestions(
    userId: string,
    query: string,
    limit = 5
  ): Promise<string[]> {
    if (!query.trim() || query.length < 2) return [];

    try {
      const results = await this.search(userId, query, { limit: limit * 2 });

      // Extract unique titles and partial matches
      const suggestions = new Set<string>();

      results.forEach(result => {
        const words = result.title.toLowerCase().split(' ');
        const queryLower = query.toLowerCase();

        words.forEach(word => {
          if (word.startsWith(queryLower) && word !== queryLower) {
            suggestions.add(word);
          }
        });

        // Add full titles that contain the query
        if (result.title.toLowerCase().includes(queryLower)) {
          suggestions.add(result.title);
        }
      });

      return Array.from(suggestions).slice(0, limit);
    } catch (error) {
      console.error('Error getting search suggestions:', error);
      return [];
    }
  }
}

export default SearchService;
