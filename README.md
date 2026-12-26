# أداة تنسيق رسائل الماجستير — جامعة القدس
# Al-Quds University — Master's Thesis Formatting Toolkit

Official browser-based formatting toolkit for Master's students and Deanship of Graduate Studies staff at **Al-Quds University (Palestine)**, built strictly from the **2025 Deanship Specifications Guide**.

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

2. **Channel 1 — Instant Faculties & Rules Auto-Sync (Zero `.exe` Rebuild):**
   - Export updated `faculties.json`, `rules.json`, or `texts.json` from the in-app **Staff Config Manager**.
   - Replace the file inside `public/config/` on GitHub (`main` branch).
   - Every installed Windows `.exe` silently fetches the updated JSON via read-only `GET`, validates it with `zod`, and caches it locally for offline runs.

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

