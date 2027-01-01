// Link zaproszenia, powrót z bramki i link z wiadomości o koncie zawierają indywidualne identyfikatory.
export function isSensitivePath(path: string): boolean {
  return /^\/*(?:rsvp|payment\/return|auth\/action)(?:[/?#]|$)/i.test(path);
}
