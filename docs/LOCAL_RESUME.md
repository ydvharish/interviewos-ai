# Resume parsing on the device

In the public demo, select a resume file or paste its text during interview setup. Review the detected skills before starting practice. The reader extracts only skills and sections supported by text in the document. It does not infer seniority, employment history or missing qualifications. Projects, experience, education, certificates and achievements are recognized when the document has matching section headings. The current vocabulary and heading detection are English.

| Input | Processing and limits |
| --- | --- |
| TXT / paste | UTF-8, up to 96,000 characters. The parser checks both the file extension and declared MIME type when present. |
| DOCX | Reads the package content types and the main Word document XML. A browser supporting raw DEFLATE handles compressed entries. Ignores images, links, headers, external relationships and macros. |
| PDF | Uses a same-origin PDF.js module worker for selectable text. Supports up to 25 pages and 96,000 characters with a 15-second extraction deadline. Password-protected and image-only documents require a text export or pasted text. |

Files must be nonempty and at most 4 MiB. DOCX packages are limited to 1,024 entries, 32 MiB of declared expanded data and 2 MB per inspected XML part. The parser verifies entry offsets, lengths and CRCs, bounds the actual inflation output, and rejects entity declarations. These limits can also reject unusually large or complex legitimate resumes.

The browser reads the file into temporary memory, extracts reviewable fields, and discards the source after parsing. This module has no upload, storage, analytics or cloud-inference path. It returns the filename, detected skills, a generated skills summary and up to five evidence lines per recognized section. The application stores the fields the user chooses to use for an interview. Local browser profiles can be inspected by anyone controlling that profile.

## Package the optional PDF reader

```sh
python scripts/install_resume_assets.py
```

The installer obtains the exact `pdfjs-dist@5.6.205` release metadata and tarball from npm, checks the pinned SHA-512 integrity string, extracts the two minified browser modules, CMaps and license notices, and verifies a second pinned SHA-256 manifest digest over all 172 files. A byte-matching local package works with `--package-dir PATH`. Publish the generated `web/assets/resume/` directory with the rest of the app. TXT and DOCX use native browser APIs and continue to work if the installer was skipped.

The service worker optionally caches the two reader modules while installing the main shell. A compatible PDF can then be parsed on a later offline visit. Additional CMaps are cached on first use. PDFs requiring a previously unused character map can require one online visit to load that asset. All optional loads target the application's own asset paths.

## Verification

```sh
node --test tests/resume-local.test.mjs
node scripts/test_resume_browser.mjs
```

The browser test requires Python, Playwright, Chromium and the pinned PDF assets. It generates synthetic text, a compressed DOCX and a selectable-text PDF, runs each through the actual browser reader, verifies the detected skills and section evidence, and checks the observed browser requests. It uses same-origin static response fixtures for transport and runs the real PDF worker and DOCX decompression. See `docs/OFFLINE.md` for the service-worker reload test.

Publisher documentation and source metadata are available from [Mozilla PDF.js](https://mozilla.github.io/pdf.js/getting_started/), [the pinned npm release](https://registry.npmjs.org/pdfjs-dist/5.6.205), and [MDN on DecompressionStream](https://developer.mozilla.org/en-US/docs/Web/API/DecompressionStream/DecompressionStream).
