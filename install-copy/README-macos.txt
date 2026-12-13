Untested and unsupported. Micah has no Mac. Use this at your own risk. Support
will take a report, but there is no promise it works.

Add Value Production Suite (macOS, unsigned and not notarized)

Pick the zip that matches your Mac:
- Apple silicon (M1/M2/M3/M4): macos-arm64
- Intel: macos-amd64

1. Verify the zip against SHA256SUMS.txt before unzipping:

       shasum -a 256 production-suite-vX.Y.Z-macos-*.zip

2. Unzip the archive, open Terminal in the unzipped folder, and run:

       chmod +x production-suite
       ./production-suite

3. The first launch is usually blocked by Gatekeeper because this binary is not
   signed or notarized. On macOS Sequoia and later:
   a. Try to run ./production-suite once so macOS records the attempt, then
      dismiss the alert.
   b. Open System Settings -> Privacy & Security and scroll to Security.
   c. Click "Open Anyway" (available for about an hour after the attempt).
   d. Confirm "Open" (enter your login password if prompted).
   e. Run ./production-suite again.

4. The launcher binds 127.0.0.1:8742 only and opens http://localhost:8742 in
   your default browser. If it does not open automatically, visit
   http://localhost:8742 in Chrome or Edge to install it as a Dock/Desktop app
   and save .avps files in place.

What is inside this zip:
- production-suite      Self-contained local launcher (binds 127.0.0.1:8742 only)
- README.txt            This guide
- SHA256SUMS.txt        Checksums for files in this zip
- static-site/          Built static web app (for optional self-hosting)
- docs/self-host.md     Self-hosting guide (unsupported)
- LICENSE               AGPL-3.0-or-later licence
- THIRD_PARTY.md        Third-party notices
