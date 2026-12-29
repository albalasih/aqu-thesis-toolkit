# أداة تنسيق رسائل الماجستير — جامعة القدس
# Al-Quds University — Master's Thesis Formatting Toolkit

Official browser-based formatting toolkit for Master's students and Deanship of Graduate Studies staff at **Al-Quds University (Palestine)**, built strictly from the **2025 Deanship Specifications Guide**.

**Web version (no installation, works on Windows, macOS & Linux):** https://albalasih.github.io/aqu-thesis-toolkit/
**Desktop apps (Windows .exe / macOS .dmg):** https://github.com/albalasih/aqu-thesis-toolkit/releases/latest

## Key Features
1. **Bilingual Web Form (Arabic RTL & English LTR, Mobile-Friendly):** Enter student, thesis, supervisor, and committee details once, preview front-matter pages live, and download a pre-populated `.docx`.
2. **Macro-Free Self-Filling `.docx` Templates (`public/templates/`):** Built with Word **Custom XML Parts + Content Controls** (`w:sdt` + `w:dataBinding`) plus Double-Write `<w:t>` values so editing a field once in Word updates every bound page automatically while remaining readable in LibreOffice, Google Docs, and Word Online.
3. **100% Local Format Checker:** Audits `.docx` files directly inside the browser (Web Worker + `JSZip` + `DOMParser`) with zero server uploads, citing exact pages in the 2025 Deanship Guide and providing step-by-step Word instructions plus a printable PDF report.
4. **Safe Auto-Fix with SHA-256 Text-Integrity Proof:** Fixes A4 paper size, binding margins (`3.0 cm` / `2.5 cm`), Latin & Complex Script fonts (`Simplified Arabic` / `Times New Roman`), font sizes (`w:sz` + `w:szCs`), line spacing (`1.0` AR / `1.15` EN), zero first-line indent, black text, centered tables/figures, and chapter page breaks — mathematically verifying 100% plain-text equality via SHA-256 before downloading a new copy.
5. **No-Code Staff Configuration Manager:** Deanship staff can update Faculties, Master's Programs, formatting thresholds, and official legal texts via `public/config/*.json` or the in-app Staff Manager with `zod` schema validation.

## Quick Start

```bash
npm install
npm run generate:templates
npm test
npm run dev
```

## macOS Users (no Mac needed to build)

1. **Web version (recommended, nothing to install):** once GitHub Pages is enabled (**Settings → Pages → Source: GitHub Actions**), every push to `main` publishes the toolkit to `https://<owner>.github.io/<repo>/`. It works in Safari and Chrome on any Mac; files are processed locally in the browser.
2. **Desktop app (.dmg):** every version tag also builds a universal (Intel + Apple Silicon) `.dmg` on GitHub's macOS runners and adds it to the same GitHub Release, with signed auto-updates.
   - The app is ad-hoc signed but **not notarized** (that needs a paid Apple Developer account). On first launch: right-click the app → **Open** → **Open**. On macOS 15+, try opening it once, then **System Settings → Privacy & Security → Open Anyway**.
3. *Simplified Arabic* is not installed on macOS by default; files still carry the correct font and print correctly from Windows.

## Production Build & Static Hosting

```bash
npm run build
```

Upload the generated `dist/` folder to any static HTTPS web server (`alquds.edu`, Nginx/Apache/IIS, GitHub Pages, or Cloudflare Pages).

## Serverless Auto-Update via GitHub (Windows `.exe` + Live Config Sync)

1. **Set your GitHub repository coordinates once:**
   ```bash
   npm run set-github -- <github-owner>/<github-repo>
   ```
   *(GitHub Actions also stamps `${{ github.repository }}` automatically on every CI build.)*

2. **Channel 1 — Signed Faculties & Rules Auto-Sync (Zero `.exe` Rebuild):**
   - Export updated `faculties.json`, `rules.json`, or `texts.json` from the in-app **Staff Config Manager** and place them in `public/config/`.
   - Sign them with the config signing key (kept **outside** the repository):
     ```bash
     npm run config:sign -- <path-to>/aqu-config-signing.key
     ```
     This writes `public/config/config.sig.json` (an Ed25519 signature over the SHA-256 of each file). Commit the JSON files **together with** `config.sig.json` and push to `main`.
   - Every installed app fetches the files via read-only `GET`, verifies the signature against the public key compiled into the app (`src/security/configSigningKey.ts`), refuses older manifests (rollback), validates with `zod`, and caches them for offline runs.
   - Files edited on GitHub without re-signing are **rejected** by installed apps (they keep their last trusted config), and `npm test` fails in CI, which blocks the release and Pages workflows until the files are signed.
   - First-time setup only: `npm run config:keygen` creates the key pair (private key in `../AQU-Config-Signing-Key/`, public key embedded in the app). Back up the private key: without it no new config can be published. Rotating it (`--force`) requires shipping a new app build first.

3. **Channel 2 — Signed `.exe` Binary Auto-Update (GitHub Releases):**
   - Add your Tauri Ed25519 private key (`aqu-thesis-toolkit.key`) to your GitHub repository under **Settings → Secrets and variables → Actions** as `TAURI_SIGNING_PRIVATE_KEY` (leave `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` empty if generated with `--ci`).
   - Push a version tag (e.g. `git tag v1.0.1 && git push --tags`) or click **Run workflow** on **Release Signed Windows App & Auto-Updater** in GitHub's Actions tab.
   - GitHub Actions compiles the signed Windows updater bundle + `latest.json` + portable `AQU-Thesis-Toolkit.exe` and publishes them to GitHub Releases. Installed apps detect the update on launch, verify the Ed25519 signature, install passively, and restart.

## License & Custom Projects (Aflak AI)

Copyright © 2026 **Aflak AI**. All Rights Reserved.  
See the [LICENSE](./LICENSE) file for full terms.

*(Al-Quds University's name, seal, official formatting guide, and thesis templates remain the property of Al-Quds University.)*

### Order Custom Apps & Software Projects
Need a custom desktop app (`.exe`), web platform, university/institutional tool, or AI-powered automation system? Contact **Aflak AI**:
- **Email:** albalasih@gmail.com
- **GitHub:** https://github.com/albalasih

