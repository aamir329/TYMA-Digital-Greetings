# TYMA Digital Greetings — Deployment Guide (Version 5)

## 1. Which folder to upload

Extract `TYMA-Digital-Greetings-Complete-Redesign.zip`. Upload the **contents** of the folder `TYMA-Digital-Greetings` (the folder that contains `server.js`, `package.json`, `render.yaml`, `public/` and `tests/`). Do not upload `node_modules`, `data/` or any `.env` file.

## 2. Replace the old project in GitHub

1. Open your private repository on GitHub.
2. In a local copy of the repository, delete the old project files, keeping the `.git` folder.
3. Copy the new files in, so the repository matches the extracted folder.
4. Keep `.gitignore` so that `node_modules/`, `.env` and `data/` are never committed.

## 3. Commit the update

```bash
git add -A
git status            # confirm no node_modules, .env or data/ are listed
git commit -m "Version 5: greeting card redesign, separate admin portal, template management"
git push origin main
```

## 4. Confirm that Render redeploys

1. In the Render dashboard, open the `tyma-digital-greetings` service.
2. Under **Events**, a new deploy starts automatically from the push. Wait for it to show **Live**.
3. Open `https://<your-service>.onrender.com/api/health`. It should show `"version":"5.0.0"` and `"database":"single-file-json"`.
4. Check that the **Disk** still shows `/var/data` mounted, so records and receipts are kept.

If you change `CAMP_EDITION`, add it under **Environment** in Render and redeploy. Otherwise the card shows the current year.

## 5. Public homepage

Open `https://<your-service>.onrender.com/`. Parents land here: they can read the instructions, choose a template, buy a PIN and create cards.

Visitors who have just updated may still see an old design for a moment. The service worker now checks for new files first, so a normal refresh is enough. If the old design persists, close the tab and reopen the site.

## 6. Administrator portal

Open `https://<your-service>.onrender.com/admin.html` (or `/admin`, which redirects there). Sign in with one of the administrator logins. The public homepage has no administrator dashboard; the only link to the portal is in the footer.

## 7. First checks after deploying

- Sign in as each role and confirm the sidebar matches the role.
- Create one test template, preview it, then deactivate it.
- Issue a cash PIN as Registration Officer and create a test greeting with it. Download the PNG and check the card.
- Check that your phone's share sheet opens from the card.
- Remove test templates and test PINs before the camp starts.

## 8. Backups

Back up `/var/data` regularly. It holds `tyma-data.json` and the `receipts/` folder. Never commit it to GitHub.
