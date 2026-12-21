# CMS pages

Staff manage the store's content pages (About Us, Privacy Policy, the education pages, the city pages and so on) under **CMS** in the admin panel. A published page is served by the storefront at `/<slug>`, and can be listed in the storefront footer.

## Setup

```bash
npm run db:migrate:cms   # creates cms_pages and cms_page_revisions (safe to run again)
npm run db:migrate:footer-texts   # creates footer_texts, the editable text under the footer (safe to run again)
npm run db:seed:cms      # optional: creates every page in scripts/cms-content/pages.json
npm run db:seed:cms -- ring-sizer-tool   # or only the pages you name (by slug)
npm run db:seed:cms -- education         # or a whole set of pages: education, customer-service, cities, landing
```

The seed script never overwrites a page whose URL already exists. Every page is listed in `scripts/cms-content/pages.json` (slug, title, `folder` (the set it came with, only used to pick pages to seed), footer group or none, footer link text, order and SEO fields). The city pages have no footer group. A page is created as an empty **draft** (nothing is live until someone writes the content and publishes it), unless its content is ready in `scripts/cms-content/<slug>.html`: it is then created with that content, cleaned by the same sanitizer, and **published**. Pictures used by those pages are in `public/storefront/<page or group>/` and are referenced by path, so they are served with the site rather than from the Media library. Page URLs follow the handles the old store used (`/pages/gold` became `/gold`), so one redirect rule `/pages/:handle` to `/:handle` covers them. Until the migration has run, the admin CMS pages explain what is missing, and the storefront simply has no content pages (an unknown URL is a normal 404 and the footer shows no columns).

## Page address renames (December 2026)

The page slugs follow the URL Slugs column of the "Shop Wedding Band Meta Tags" sheet (for example `/contact` is now `/contact-us`, `/gold` is `/gold-jewelry-guide`, `/los-angeles` is `/wedding-bands-los-angeles`, and the collection `new-arrivals` is `new-arrival-wedding-bands`). The full old-to-new list is `RENAMED_PAGES` / `RENAMED_COLLECTIONS` in `redirects.config.js`, which also 301-redirects every old address (and the old store's `/pages/<old>`) to the new one in a single hop. `scripts/cms-content/pages.json` and the export file hold the new slugs. A database that still has the old slugs is brought up to date with `node scripts/rename-page-slugs-2026-12.mjs` (a dry run), then `--apply` after a backup.

## Data

SQL: [`cms-pages-table-only.sql`](cms-pages-table-only.sql) and [`footer-texts-table-only.sql`](footer-texts-table-only.sql).

| Table | Purpose |
| --- | --- |
| `cms_pages` | One row per page: `slug` (unique, the public URL), `title`, `content_html`, `seo_title`, `seo_description`, `status` (`draft` / `published`), `footer_group` (`customer-service` / `education` / none), `footer_label`, `position`, who created and last updated it. |
| `cms_page_revisions` | The title and body a save replaced. The latest 20 per page are kept; deleting a page deletes its revisions. |
| `footer_texts` | The text under the storefront footer panel: one row per page address (`path`, e.g. `/classic-wedding-bands` or `/collections/eternity-bands`) with plain-text `content` and a `hidden` flag, plus one row with `path = '*'` for every other page. |

The body is HTML. It is cleaned by the **cms profile** of `src/lib/sanitizeHtml.js` when saved and again when shown, so HTML that reached the table another way (a script, a manual edit) still cannot run on the storefront.

## Permissions

CMS uses the existing **Content / CMS** module (`content.*`, see `src/lib/permissions.js`). The sidebar item must keep the id `content`; renaming it orphans permissions already granted.

| Permission | Allows |
| --- | --- |
| `content.view` | The page list. |
| `content.create` | Add Page. Needs `content.publish` to save as Published, otherwise it is saved as a draft. |
| `content.edit` | The editor, the version history and uploading images or PDFs for a page. |
| `content.publish` | Changing a page between Draft and Published. |
| `content.delete` | Deleting a page. |

Roles with full access get all of these. Other roles are set up in Settings → Admin & Roles. The permission is enforced in every API route (middleware does not cover `/api`) and by `src/lib/routePermissions.js` for the admin pages.

## Admin pages

| URL | Permission | |
| --- | --- | --- |
| `/admin/cms` | `content.view` | All pages, with search and status/footer filters. Edit and Delete show only to roles that hold them. |
| `/admin/cms/new` | `content.create` | Add Page. The URL follows the title until it is edited by hand. |
| `/admin/cms/[id]/edit` | `content.edit` | Editor. |
| `/admin/cms/footer-text` | `content.edit` | Footer Text: the text under the storefront footer panel (see below). |

The editor (`src/components/cms/`) is a TipTap rich-text editor with an HTML source tab. It supports headings, bold/italic/underline/strike, lists, quotes, alignment, links (optionally shown as a button), images from the Media library or a new upload, PDF upload and link, tables and rules. It also has SEO fields, a preview of the unsaved page, and Version history, where Restore loads an earlier version into the editor and nothing changes until the page is saved.

Saving sends the `updatedAt` the editor loaded. If someone else saved in between, the server answers 409 and the editor offers to reload rather than overwriting their work.

Changing a page's URL does not redirect the old one.

## API

All routes use the `{ success, data }` / `{ success: false, error }` envelope. A validation failure also returns `field` and `errors` (field → message).

| Route | Permission | |
| --- | --- | --- |
| `GET /api/cms/pages` | `content.view` | List, without bodies. |
| `POST /api/cms/pages` | `content.create` | Create. 409 on a duplicate URL. |
| `GET /api/cms/pages/[id]` | `content.view` or `content.edit` | One page with its body. |
| `PUT /api/cms/pages/[id]` | `content.edit` | Save. Takes the page fields and `expectedUpdatedAt`. 409 on a conflict or duplicate URL. |
| `DELETE /api/cms/pages/[id]` | `content.delete` | Delete. |
| `GET /api/cms/pages/[id]/revisions` | `content.edit` | Earlier versions, newest first, without bodies. |
| `GET /api/cms/pages/[id]/revisions/[revisionId]` | `content.edit` | One earlier version. |
| `GET /api/cms/footer-texts` | `content.view` | The footer text entries, the all-pages one first. |
| `PUT /api/cms/footer-texts` | `content.edit` | Replaces them all. Body `{ entries: [{ path, content, hidden }, ...] }`, the all-pages entry (`path: "*"`) first; entries left out are removed. A validation failure returns `errors` keyed by position in `entries`. |
| `POST /api/media` with `purpose=cms` | `content.create` or `content.edit` | Image upload (added to the Media library) or a PDF (stored and linked from the page only, up to 10 MB). |

Rules shared by the form and the server live in `src/lib/cmsRules.js`: title, URL, body, SEO and footer limits, and the reserved URLs. A page can never take a URL the storefront already uses (`cart`, `checkout`, `collections`, `products`, `search`, `account`, `login`, `admin`, `api` and so on).

## Storefront

- `src/app/(site)/[slug]/page.js` shows a published page: heading band with the title, a `/`-separated breadcrumb, then the body inside `<article id="cms-article">`. The article carries no `cms-content` class, so the body gets none of the default typography in `storefront.css` and is styled by the site's own CSS and the classes written in the HTML. Draft and unknown URLs are a 404. Next serves the storefront's own routes before this one.
- `SiteFooter` lists published pages that are placed in a footer column (Customer Service, Education), using the page's footer link text or its title. Customer Service and Education are each laid out as two lists, set by `columns` on the group in `cmsRules.js`. It is read per request, so publishing a page updates the footer straight away.
- **Footer text.** The text under the footer panel is edited under **CMS -> Footer Text** (`/admin/cms/footer-text`). The *All other pages* box is shown on every page without an entry of its own; **Add a page** adds a page address (the home page, `/`; a CMS page such as `/classic-wedding-bands`; or a category such as `/collections/eternity-bands`) with its own text. The address box offers the home page, published CMS pages and visible categories. A blank line starts a new paragraph. **Hide footer text** on an entry makes that page show no text (the footer links, cities and icons stay), and on *All other pages* hides it everywhere that has no entry of its own; the text is kept so it can be shown again, and a hidden entry may be empty. The text is plain text, never HTML. Rules (address format, limits) are in `src/lib/footerTextRules.js` and run in the form and again on the server. `SiteFooter` reads the table per request and `FooterBlurb` picks the entry for the current path. Until staff save, and when the table has not been migrated or cannot be read, the footer shows the text the store launched with (`DEFAULT_FOOTER_TEXTS`), and the admin form starts from it so the first save keeps it. Once saved, the table is the source of truth: removing a page entry gives that page the all-pages text.
- **Full-width pages written as HTML.** A page whose body starts with `<div class="smb-landing">` is shown edge to edge with no heading band, like a landing page, and should carry its own `<h1>` (the storefront only promotes the first `<h2>` when there is none). `src/cms-html/wedding-bands.html` is the Wedding Band page built this way (Tailwind classes, icons in `public/storefront/wedding-band-new/icons/`); paste it into the page's HTML tab. The Tailwind CSS for a page's classes is built per page by `src/lib/utilityCss.js` and is scoped to the body (`:where(#cms-article)`; a blog post's body is `#blog-article`), so a class used in a page (`md:grid-cols-2`, `text-white`) can never restyle the header or footer, which use the same class names.
- **Landing pages.** A page whose body starts with a `cms-hero` table is a landing page: the storefront shows it edge to edge with no heading band, and the heading inside the hero becomes the page's `<h1>` (so keep the hero as the first thing on the page). A page whose body starts with a `cms-luxe-hero` table (gold and navy design: photo, gold eyebrow line, serif heading, gold button, followed by a `cms-luxe-tiles` table of photo cards) is a landing page too. The Wedding Band page (`/wedding-bands`, from `scripts/cms-content/wedding-bands.html`; it moved from `/wedding-band`, which now redirects) uses it; the storefront's **Wedding Bands** nav link opens it (`WEDDING_BANDS_PAGE_HREF` in `navLinks.js`), and the mega menu still opens on hover. Without the page the link would 404, so seed it with `npm run db:seed:cms -- wedding-bands`. The earlier `cms-hero` layout is kept as a draft at `/wedding-bands-old` (`scripts/cms-content/wedding-bands-old.html`). The **Anniversary Bands** and **Classic Bands** nav links open `/anniversary-bands` and `/classic-wedding-bands` (from `scripts/cms-content/anniversary-bands.html` and `classic-bands.html`, `ANNIVERSARY_BANDS_PAGE_HREF` / `CLASSIC_BANDS_PAGE_HREF` in `navLinks.js`): the same gold and navy design as `/wedding-bands`, a `cms-luxe-hero` table plus a `cms-luxe-tiles` table with one row of two cards. A luxe tiles row with exactly two cells is laid out as two wide cards in a narrower column, so no extra class is needed. Seed them with `npm run db:seed:cms -- anniversary-bands classic-bands`.
- **Her / Him landing page.** A page that holds a `cms-split` table is also a landing page (edge to edge, its first heading becomes the `<h1>`). `/wedding-bands-her-him` (from `scripts/cms-content/wedding-bands-her-him.html`) is the second Wedding Band layout: a centered intro, a `cms-split` table of two colour-blocked halves (picture, label, title, text, button) with an "&" between them, an "Explore more styles" heading and a `cms-chips` table of four linked cards. It is a separate page. Seed it with `npm run db:seed:cms -- wedding-bands-her-him`.
- A page can carry a placeholder for an interactive part. A paragraph with the class `cms-embed-contact-form` is replaced by the contact form (see `docs/storefront/contact-form.md`) by `CmsEmbeds`, which only pages that contain a placeholder load.

## What the sanitizer keeps

The cms profile keeps paragraphs, headings, text formatting, lists, quotes, links (`https`, `mailto`, `tel`, `/path`, `#anchor`; an `https` link opens in a new tab only if its HTML says `target="_blank"`, otherwise in the same tab), images (`https` or `/path`, with alt and size), tables, rules, figures and code. Any class name is kept (up to 20 per tag, no whitespace, quotes, angle brackets or backslashes), including Tailwind-style names such as `sm:grid-cols-2` and `border-t-[5px]`, so authors can add their own classes in the HTML source; one only has an effect if some CSS styles it. Tailwind only compiles the classes it finds in `src/`, so HTML that uses Tailwind classes the storefront does not already use needs a copy in `src/cms-html/` (scanned by `tailwind.config.js`), e.g. `src/cms-html/diamond-education.html`. A class's `>` and `&` are kept (and written back as entities), so Tailwind arbitrary variants such as `[&>li::marker]:text-[#d4920a]` survive. Any Tailwind class typed into a page or blog post now gets its CSS automatically: `src/lib/utilityCss.js` runs Tailwind over the page's own HTML when it is shown and the CMS page and blog post routes put the result in a `<style>` beside the body (cached per server process by the HTML's hash, no deploy and no database change). `src/cms-html/utility-classes.html` is no longer needed for that; it only matters for classes used outside CMS/blog bodies. `<span>` is kept too (class only, no style or event attributes), so a bullet drawn as an empty `<span class="… rounded-full bg-…">` inside an `<li>` works. `<div>` wrappers are kept by the sanitizer, but the visual editor cannot represent them: a page that contains one opens in the HTML tab, and switching to Visual asks first, because Visual removes the wrappers. Write such pages in the HTML tab. The classes `storefront.css` draws for the editor's own tools are:

| Class | On | Looks like | Set with |
| --- | --- | --- | --- |
| `cms-btn`, `cms-btn-outline` | link | red button, outlined button | the **Link** tool's style list |
| `cms-align-center`, `cms-align-right` | paragraph, heading | aligned text | the alignment buttons |
| `cms-lg` | heading | the larger, lighter heading of the long education pages | HTML source |
| `cms-accent` | heading | blue uppercase heading | HTML source |
| `cms-or` | paragraph | a line either side of its text ("or") | HTML source |
| `cms-plain`, `cms-striped`, `cms-cards`, `cms-columns`, `cms-products` | table | no grid; dark header with shaded rows (an empty cell is a gap, so two tables sit side by side); a grid of cards; side-by-side columns; a row of four product cards | the table tools' **Table style** list |
| `cms-hero`, `cms-tiles` | table | a full-width hero (picture on the left half, heading and text on a pale panel) and a full-width grid of three category tiles per row (picture, title, text, outline button) | the table tools' **Table style** list |
| `cms-split`, `cms-chips` | table | two full-width colour-blocked halves with an "&" between them (picture, label, title, text, button); a row of four small cards whose heading link covers the whole card | the table tools' **Table style** list |
| `cms-small` | paragraph | fine print | HTML source |
| `cms-photo-right` | image | a rounded photo floated beside the text | HTML source |
| `cms-embed-contact-form` | paragraph | replaced by the contact form | HTML source |
| `cms-contact` | table | the Contact page layout: a navy info panel (first cell) beside a white form card (second cell) | the table tools' **Table style** list |
| `cms-contact-phone`, `cms-contact-mail` | paragraph | a row in the info panel with a round phone or email icon (first line is the label, then the link) | HTML source |
| `cms-social` | paragraph | the "Follow us" row: its links become round icon buttons, the link text is kept only for screen readers | HTML source |
| `cms-social-facebook`, `cms-social-x`, `cms-social-instagram`, `cms-social-pinterest` | link | which icon a `cms-social` link shows (icons in `public/storefront/contact/icons/`) | the **Link** tool's style list |

 Scripts, event handlers, styles, iframes, forms and `data:` or `javascript:` URLs are removed. The default (basic) profile used by product descriptions is unchanged.
