Add Value Production Suite (Windows x64)

This download is the official Windows build. It is not code-signed yet.
Windows Defender SmartScreen will likely show "Windows protected your PC" the
first time you run it. That warning means Windows does not recognise the file
yet, not that it has found malware. Only continue if you got this file from the
official release and the SHA-256 checksum matches.

1. Check the zip before unzipping (optional, recommended).
   Open PowerShell in the folder that holds the zip and run:

       Get-FileHash -Algorithm SHA256 .\production-suite-vX.Y.Z-windows-x64.zip

   Compare the hash with the matching line in SHA256SUMS.txt next to the
   download. If it does not match, do not open the zip.

2. Unzip the folder somewhere you want to keep it (for example, your Desktop
   or Documents folder).

3. Double-click "Production Suite.exe".

4. If you see a blue "Windows protected your PC" screen, click "More info",
   confirm the app name is "Production Suite.exe", and click "Run anyway".
   (This allows this file only; it does not turn SmartScreen off.)

5. A console window opens and your browser opens at http://localhost:8742.
   - Leave the console window open while you work; close it to stop the server.
   - Use Microsoft Edge or Google Chrome to install the app and to save .avps
     project files in place. (In Firefox the app still runs and Save downloads
     a copy.)

6. Pin it to your Desktop or Taskbar (recommended):
   - In Edge or Chrome at http://localhost:8742, click the "Install app" icon
     at the right edge of the address bar (or Menu -> Apps -> Install this site
     as an app).
   - Once installed, you can pin "Add Value Production Suite" to your Taskbar
     or Start Menu and open it in its own clean app window — it works offline!
   - You can also right-click "Production Suite.exe" -> Send to -> Desktop
     (create shortcut) or Pin to taskbar.

7. If Windows blocks the file with no "Run anyway" button, your PC may be
   managed by an organisation or have Smart App Control enabled. Do not disable
   Windows security features; you can build from source or use the unsupported
   static-site/ folder (see docs/self-host.md).

What is inside this zip:
- Production Suite.exe  Self-contained local launcher (binds 127.0.0.1:8742 only)
- README.txt            This guide
- SHA256SUMS.txt        Checksums for files in this zip
- static-site/          Built static web app (for optional self-hosting)
- docs/self-host.md     Self-hosting guide (unsupported)
- LICENSE               AGPL-3.0-or-later licence
- THIRD_PARTY.md        Third-party notices
