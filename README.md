# Daybook — daily goal tracker

A small daily check-in app: log workout minutes, journaling time, meals and
calories, money spent, job applications (plus follow-ups and who to apply to
next), and tomorrow's to-dos. Every account only sees its own entries.

Built with plain **HTML, CSS and JavaScript** — no build step, no framework.
Originally prototyped with [Lovable](https://lovable.dev) and then written out
as a static site.

## Files

| File | What it is |
| --- | --- |
| `index.html` | All four screens (landing, sign in, today, history) |
| `styles.css` | Design system: warm paper theme, Instrument Serif + Work Sans |
| `app.js` | Auth, hash routing, and all database reads/writes |
| `config.js` | Public backend URL + publishable key |

## Run it locally in VS Code

Any static server works, because the app is just files:

```bash
# option 1 — VS Code extension
# install "Live Server", then right-click index.html → "Open with Live Server"

# option 2 — python
python3 -m http.server 5500

# option 3 — node
npx serve .
```

Then open `http://localhost:5500`.

> Open it through a server, not by double-clicking the file — the `file://`
> protocol blocks the auth callback.

## Publish on GitHub Pages

1. Create a new repository and push these files to the `main` branch.
2. Repo **Settings → Pages → Source: Deploy from a branch → main / root**.
3. Wait a minute; your site is live at
   `https://<your-username>.github.io/<repo-name>/`.

The repository must be **public** for free GitHub Pages.

### Auth on the published URL

Email + password sign-in works right away. For **Continue with Google**, the
GitHub Pages URL has to be added to the backend's allowed redirect URLs — do
that in the Lovable project settings for the original app (Cloud → Users → Auth
settings → URL configuration) and add:

```
https://<your-username>.github.io/<repo-name>/
```

## Backend

Data lives in a hosted Postgres database (Supabase, provisioned through
Lovable Cloud) in a `daily_entries` table with Row Level Security, so each
signed-in user can only read and write rows where `user_id = auth.uid()`.
The keys in `config.js` are publishable client keys and are safe to commit.

## Credits

Designed and built by me with the help of AI — first prototyped in
[Lovable](https://lovable.dev), then hand-assembled into this static version.
