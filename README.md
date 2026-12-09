# Landing pages

Source for the public landing site at <https://g3stavo73.github.io/HacingHub/>.
The static site is assembled by `scripts/assemble-pages.mjs`, which copies
this directory to the built site root and `docs/assets/` to `site/assets/` —
so `./assets/hacinghub-logo.webp` on the landing resolves to
`docs/assets/hacinghub-logo.webp` here.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Landing markup: nav (hamburger on mobile, Download menu: Cloud / app / terminal), hero with a static composer visual, features, comparison, platform, pricing, downloads, resources and company sections, plus the theme scripts |
| `styles.css` | All landing styles, pure black/white light and dark themes |
| `README.md` | This file |

## Theme (light / dark)

The landing is light-first: **light is the default**. A theme toggle in the
nav (moon/sun button, next to Sign in) switches between light and dark; the
whole page re-themes because every color comes from CSS variables, with a
`[data-theme="dark"]` override block in `styles.css` covering every section
(nav, hero, composer, feature cards, comparison, platform, pricing,
downloads, resources, company, footer). Both themes are pure black/white:
light is pure white (`#ffffff`) surfaces with black (`#000000`) text, dark
is pure black surfaces with white text.

- On first visit, with no stored choice, the page follows the OS
  `prefers-color-scheme` (dark if the OS prefers dark, otherwise light).
- Once the visitor toggles, the choice is stored in `localStorage` under
  `hacinghub-landing-theme` (`light` or `dark`) and applied before first
  paint by the small inline script in `<head>`, so there is no light flash
  on a dark visit.
- The `color-scheme` meta is `light dark` and the `theme-color` meta is
  updated by the scripts (`#ffffff` light, `#000000` dark).

This is the landing's own theme, separate from the in-app theme: the app
(under `/app/`) has its own Light / Dark / System setting with custom
accent colors in Settings, and the login page has its own labeled
"Tema: Claro / Tema: Escuro" toggle.

## Logo

The brand mark everywhere on the landing is `hacinghub-logo.webp` — the HH
monogram of connected nodes in a mint/teal gradient, with transparent
corners and a rim so it reads on both pure white and pure black surfaces.
It is used as-is: square, never stretched or recolored.

- Favicon: `./assets/hacinghub-logo.webp`
- Header brand icon: `./assets/hacinghub-logo.webp` (38×38)
- Source of truth: `apps/web/public/hacinghub-logo.webp`; the copy in
  `docs/assets/` must be kept in sync with it (copy, do not re-export).
- The older `docs/assets/icon.png` is no longer referenced by the landing;
  it is left in place and untouched.

The same logo file is the app favicon (`apps/web/index.html`, relative
`hacinghub-logo.webp` so it resolves under the `/HacingHub/app/` base on
GitHub Pages), the login-page brand mark (`apps/web/src/pages/Login.tsx`),
and the logo at the top of the repository `README.md`.

## Documentation links on the landing

The **Resources** section links to the repository documentation:

- **Documentation** — the repository README.
- **GitHub App** — `docs/github-app.md`: the platform-managed GitHub App
  (App ID `6101774`, installed on `@g3stavo73`, installation `190117065`),
  how to install it, that it needs a private key set on the server to
  operate and reports "not configured" without one, and the Test connection
  action on Agent Tools → Integrations.
- **Providers** — `docs/providers.md`: providers grouped by status, one
  clear setup action and plain-language guidance; provider testing needs a
  connected server.
- **Releases** and **Source code**.

The landing never claims a server-dependent feature works without a server:
the hero status line says "HacingHub Cloud · runs in your browser — no
server setup needed", which is the labeled in-browser demo (canned replies,
no model); provider / GitHub App testing is described as requiring a
connected server.

## Editing

Edit `index.html` / `styles.css` here, then run the Pages assembly
(`node scripts/assemble-pages.mjs`, run by the Pages workflow) to verify the
built site. Keep the page static: system font stack only, no external
fetches; the only scripts are the two small theme scripts in `index.html`.
