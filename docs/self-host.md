# Self-Hosting `static-site/` (Optional, Unsupported)

Every release zip includes a `static-site/` folder containing the complete, offline-capable web app.

This is an optional, unsupported way to run Add Value Production Suite from your own HTTPS domain — for example, if you want to install it on a phone or tablet, or if a managed workstation blocks unsigned local executables.

## Quickest Option: Cloudflare Pages Direct Upload

1. Sign in to [Cloudflare Pages](https://dash.cloudflare.com/) (free tier).
2. Create a new Pages project using **Direct Upload**.
3. Drag and drop the `static-site/` folder from your release zip and click **Deploy**.
4. Open your `https://<your-project>.pages.dev` URL on your desktop, tablet, or phone and install it as a PWA.

## Any Other Static HTTPS Host

Upload the contents of `static-site/` to any static HTTPS web server (GitHub Pages, Netlify, S3/CloudFront, Nginx, Caddy, etc.) with:

- `sw.js`, `index.html`, and `manifest.webmanifest` served with `Cache-Control: no-cache`
- Standard MIME types for `.js`, `.mjs`, `.css`, `.webmanifest`, `.woff2`, `.svg`, `.png`
- HTTPS enabled (required by browsers for Service Workers / offline install and File System Access)

## Moving Projects Between Devices

All project data lives locally in your browser storage and in `.avps` project archives. Save your project as a `.avps` file (Ctrl+S / Download Project File) to move it between your launcher (`http://localhost:8742`) and a self-hosted copy.
