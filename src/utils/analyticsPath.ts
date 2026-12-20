// Link zaproszenia i powrót z bramki zawierają indywidualne identyfikatory.
export function isSensitivePath(path: string): boolean {
  return /^\/*(?:rsvp|payment\/return)(?:[/?#]|$)/i.test(path);
}
