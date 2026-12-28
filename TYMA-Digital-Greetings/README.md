# TYMA Digital Greetings — Version 5

**THE YOUNG MUSLIM ASSOCIATION — TYMA — OYO-OGBOMOSHO ZONE**

A single-server application for camp greetings, parent payment receipts, one-time PINs and camp administration. It uses one persistent JSON data file, local receipt storage and an Express server. It does not use Firebase, Cloudinary, WhatsApp or any paid service.

## What is included

**Public website (`/`)**
- Hero section with a live sample greeting card, camp introduction, three-step guide and parent instructions.
- Greeting templates grouped by occasion, each with a card preview. Parents choose a template, edit the message, and see the live preview.
- Payment instructions for OPay account **8101170812** (account name **Saheed Mus'ab**). Text package ₦50, call package ₦100.
- Parent receipt submission (camper name, parent or guardian, phone, package, receipt image or PDF).
- One-time PIN entry, then greeting creation.
- Finished greeting card with **Download PNG**, **Download JPG**, **Print**, **Share** (device share sheet where supported) and **Full screen**.
- Camp announcements and support contacts.

**Greeting card**
- Deep forest-green design with a gold double frame, rounded corners, Islamic rosette ornaments, the TYMA logo, the organisation name, the zone, the camp edition badge, an Arabic bismillah line, a template Arabic line, the recipient, the message, the sender and a verification reference.
- The card is drawn from one SVG design. Downloads embed the Amiri and Noto Serif fonts and the logo, so the file does not depend on the device having the right fonts.
- The message box grows and shrinks text automatically. Messages up to 600 characters are never cut off.
- The card never shows the PIN. It shows a verification reference derived from the greeting record.

**Administrator portal (`/admin.html`)**, separate from the public website
- Its own sign-in page and dashboard, with a sidebar and responsive layout.
- Sections: dashboard overview, parent registrations, payment verification, greeting PIN register, cash PIN issuance, greeting templates (with categories and preview), announcements (draft, publish, scheduled, urgent, archive, edit, delete), **greeting cards** (search, date filter, select, download as ZIP), camp statistics, administrator accounts (Super Admin only), and security and activity logs (Super Admin only).
- Only the sections permitted for the signed-in role are shown. The server enforces the same rules on every request.

## Roles

- **Super Administrator** (`admin111@g.ma.tyma`, `admin222@g.ma.tyma`): everything, including administrator accounts and logs.
- **Administrator** (`adminmanage@tyma`): receipts, PINs, templates, announcements, statistics.
- **Registration Officer** (`register@tyma`): cash PIN issuance, PIN register, read-only templates and announcements.

The four built-in accounts and their passwords are defined in `server.js` as requested. Passwords are bcrypt-hashed before storage and are never sent to the browser. Keep the repository private.

## Greeting cards: select and download

Super Administrators and Administrators can open **Greeting cards** in the portal. Each row is a greeting that a parent created. To download:

- tick one or more cards, or use **Select all shown** after filtering by name, date or reference;
- press **Download selected** or **Download all shown**;
- choose **JPG** (smaller files, the default) or **PNG** (sharper).

The browser builds each card and packs it into a ZIP file. Each ZIP holds up to 60 cards, so a larger selection downloads as several numbered ZIP files. Files go to the browser's normal download folder. Keep the admin tab open until the download finishes, and allow multiple downloads if the browser asks.

Card images are not stored on the server. They are created on demand from the saved greeting text, so a card always matches the record. Each export is logged in the activity log with the number of cards and the format.

## Templates and categories

Administrators can, from the portal:
- create, edit, delete, publish and unpublish templates;
- set each template's title, short description, occasion, optional Arabic line and message;
- use `{recipient}` and `{sender}` in a message to insert names automatically;
- preview a template with sample names before publishing it;
- create, rename and delete occasions. An occasion that still has templates cannot be deleted until they are moved.

Ten starter templates are created the first time the database is opened. Starter content is only added once. If an administrator deletes every template, it is not recreated at restart.

## Data

All records are kept in `DATA_DIR/tyma-data.json`. Receipts are stored in `DATA_DIR/receipts/`. Version 5 is backward compatible with version 4 data: existing records, PINs, receipts and administrator accounts are kept unchanged. New fields (template descriptions, Arabic lines, categories, greeting references) are added automatically.

The app writes the JSON file atomically. Do not edit the file while the service is running. Back up the whole `DATA_DIR` regularly.

## Environment variables

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | HTTP port | `3000` |
| `DATA_DIR` | Persistent data folder | `./data` (Render uses `/var/data`) |
| `SESSION_SECRET` | Signs admin sessions. Set a long random value. | Random per start (sessions end on restart) |
| `PAYMENT_ACCOUNT`, `PAYMENT_BANK`, `PAYMENT_NAME` | Payment details shown to parents | 8101170812 / OPay / Saheed Mus'ab |
| `TEXT_PRICE`, `CALL_PRICE` | Package prices in naira | 50 / 100 |
| `SUPPORT_PHONE_1`, `SUPPORT_PHONE_2` | Support numbers | 08101170812 / 07064216461 |
| `CAMP_EDITION` | Text shown on the card badge | `Camp Edition <current year>` |

## Local test

Requires Node.js 20 or newer.

```bash
npm install
cp .env.example .env          # then set SESSION_SECRET
npm start                     # open http://localhost:3000
```

Run the API test suite against a running server with a fresh `DATA_DIR`:

```bash
BASE_URL=http://localhost:3000 npm test
```

## Deploy on Render

See `DEPLOYMENT_GUIDE.md`. The included `render.yaml` is unchanged from version 4. It configures a persistent disk at `/var/data`.

## Known limitations

- **Arabic text.** The Arabic phrases in the starter templates were written for this release and should be checked by a fluent reader before the camp.
- **PIN checking at scale.** PINs are stored as bcrypt hashes, so redeeming a PIN compares it against stored PINs one at a time. This is fine for a camp of hundreds of PINs. For thousands, add a fast lookup column, which is a future change.
- **Browser testing.** Automated tests cover the API and the page scripts in a DOM environment. The card's PNG and JPG export and the mobile layout should be checked on a real phone before the camp.
- **Receipts are not verified automatically.** Staff must confirm each transfer in OPay before approving.

## Privacy

The app handles children's names, parent phone numbers and payment receipts. Restrict administrator access, publish a privacy notice, define how long receipts are kept, and remove records that are no longer needed.
