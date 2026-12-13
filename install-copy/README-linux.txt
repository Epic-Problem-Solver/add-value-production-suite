Add Value Production Suite (Linux)

This download is the official Linux build (x64 or arm64; the arm64 build is
CI-tested and not hands-on tested on ARM hardware).

1. Verify the zip against SHA256SUMS.txt before unzipping:

       sha256sum -c SHA256SUMS.txt --ignore-missing

2. Unzip the archive and run the launcher from a terminal:

       chmod +x production-suite
       ./production-suite

3. The launcher binds 127.0.0.1:8742 only and opens http://localhost:8742 in
   your default browser (via xdg-open). If no browser opens automatically, open
   http://localhost:8742 yourself.

4. Leave the terminal open while you use the app; close it or press Ctrl+C to
   stop the server.

5. For Desktop / Taskbar pinning and saving .avps files in place, open
   http://localhost:8742 in Chromium or Chrome and click the "Install app" icon
   in the address bar. Installed copies continue working offline. In Firefox
   the app still runs and Save downloads a copy.

What is inside this zip:
- production-suite      Self-contained local launcher (binds 127.0.0.1:8742 only)
- README.txt            This guide
- SHA256SUMS.txt        Checksums for files in this zip
- static-site/          Built static web app (for optional self-hosting)
- docs/self-host.md     Self-hosting guide (unsupported)
- LICENSE               AGPL-3.0-or-later licence
- THIRD_PARTY.md        Third-party notices
