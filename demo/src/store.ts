/**
 * The demo's "database": localStorage, seeded with invented notes.
 * A real app would use IndexedDB (Dexie, idb); the handlers would not change.
 */
export interface Note {
    id: string;
    title: string;
    body: string;
    tag: string;
    updatedAt: string;
    /** Bumped on every save: what a queued save checks it was made from. */
    version: number;
}

const KEY = 'inertia-unplugged-demo:notes';

const SEED: Note[] = [
    {
        id: 'n1',
        title: 'Heron at the east pond',
        body: 'Grey heron, standing in the reeds for twenty minutes before it struck. Water still and cold; mist lifting by 8:10.',
        tag: 'birds',
        updatedAt: '2026-11-02T08:14:00Z',
        version: 1,
    },
    {
        id: 'n2',
        title: 'Fern count, north slope',
        body: 'Forty-one sword ferns between the two marker posts. Last spring it was thirty-four. The new growth is mostly under the fallen cedar.',
        tag: 'plants',
        updatedAt: '2026-11-05T15:40:00Z',
        version: 1,
    },
    {
        id: 'n3',
        title: 'Trail washout near the bridge',
        body: 'About two metres of the lower trail slumped after the storm. Passable on foot, not with a cart. Flag it for the volunteer crew.',
        tag: 'trails',
        updatedAt: '2026-11-09T11:02:00Z',
        version: 1,
    },
    {
        id: 'n4',
        title: 'Woodpecker drumming',
        body: 'Pileated woodpecker drumming on the dead alder by the boardwalk. Three bursts, a minute apart. Rectangular holes, fresh chips below.',
        tag: 'birds',
        updatedAt: '2026-11-12T07:55:00Z',
        version: 1,
    },
];

export function allNotes(): Note[] {
    const saved = localStorage.getItem(KEY);

    return saved === null ? structuredClone(SEED) : (JSON.parse(saved) as Note[]);
}

export function findNote(id: string): Note | undefined {
    return allNotes().find((note) => note.id === id);
}

export function saveNote(note: Omit<Note, 'id' | 'updatedAt' | 'version'> & { id?: string }): Note {
    const notes = allNotes();
    const before = notes.find((existing) => existing.id === note.id);
    const saved: Note = {
        ...note,
        id: note.id ?? `n${String(Date.now())}`,
        updatedAt: new Date().toISOString(),
        version: (before?.version ?? 0) + 1,
    };
    const index = notes.findIndex((existing) => existing.id === saved.id);

    if (index === -1) {
        notes.unshift(saved);
    } else {
        notes[index] = saved;
    }

    localStorage.setItem(KEY, JSON.stringify(notes));

    return saved;
}

export function resetNotes(): void {
    localStorage.removeItem(KEY);
}

/**
 * The demo's "someone else saved this on another device": the server copy
 * changes and its version moves on, while this tab still holds the old one.
 */
export function changeOnServer(id: string): Note | undefined {
    const note = findNote(id);

    if (note === undefined) {
        return undefined;
    }

    return saveNote({ ...note, body: `${note.body}\n\nChecked again from the office: still there.` });
}
