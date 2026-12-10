import { LocalRouter, errors, pages, redirect } from '@teylabs/inertia-unplugged';
import type { DemoPages } from './pages.generated';
import { allNotes, findNote, resetNotes, saveNote } from './store';

// Keyed on the GENERATED map: a payload that does not match a page's
// `defineProps` is a compile error, not a broken tab.
const page = pages<DemoPages>();

function validate(body: Record<string, unknown>) {
    const title = String(body.title ?? '').trim();
    const failures: Record<string, string> = {};

    if (title === '') {
        failures.title = 'Give the note a title.';
    }

    return { title, body: String(body.body ?? ''), tag: String(body.tag ?? '').trim() || 'misc', failures };
}

/** The whole "server": routes in Laravel's brace syntax, answered in the browser. */
export const routes = new LocalRouter()
    .get('/', ({ query }) => {
        const tag = query.get('tag');
        const notes = allNotes().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

        return page('Notes/Index', {
            notes: tag === null ? notes : notes.filter((note) => note.tag === tag),
            tags: [...new Set(notes.map((note) => note.tag))].sort(),
            tag,
        });
    })
    .get('/notes/create', () => page('Notes/Edit', { note: null }))
    .post('/notes', ({ body }) => {
        const input = validate(body);

        if (Object.keys(input.failures).length > 0) {
            // `back` is where the form lives: Inertia sends no Referer.
            return errors(input.failures, '/notes/create');
        }

        return redirect(`/notes/${saveNote(input).id}`);
    })
    .get('/notes/{note}', ({ params }) => {
        const note = findNote(params.note);

        return note === undefined ? page('NotFound', { path: `/notes/${params.note}` }) : page('Notes/Show', { note });
    })
    .get('/notes/{note}/edit', ({ params }) => {
        const note = findNote(params.note);

        return note === undefined ? page('NotFound', { path: `/notes/${params.note}` }) : page('Notes/Edit', { note });
    })
    .put('/notes/{note}', ({ params, body }) => {
        const input = validate(body);

        if (Object.keys(input.failures).length > 0) {
            return errors(input.failures, `/notes/${params.note}/edit`);
        }

        // The stale-write check a real server makes. `conflict` is the key a
        // queued save looks for by default, so this needs no configuration.
        if (Number(body.version) !== findNote(params.note)?.version) {
            return errors({ conflict: 'This note changed on the server since you started editing it.' }, `/notes/${params.note}/edit`);
        }

        saveNote({ ...input, id: params.note });

        return redirect(`/notes/${params.note}`);
    })
    .post('/reset', () => {
        resetNotes();

        return redirect('/');
    });
