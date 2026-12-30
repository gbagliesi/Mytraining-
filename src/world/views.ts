export type View = 'inseguimento' | 'fianco' | 'istruttore' | 'soggettiva';
/** A filmed road was shot from one spot: from behind the riders, or without them. */
export const FILM_VIEWS: View[] = ['inseguimento', 'soggettiva', 'istruttore'];
export const VIEWS: { id: View; label: string }[] = [{ id: 'inseguimento', label: 'Alle spalle' }, { id: 'fianco', label: 'Di fianco' }, { id: 'istruttore', label: 'Istruttore' }, { id: 'soggettiva', label: 'Soggettiva' }];
