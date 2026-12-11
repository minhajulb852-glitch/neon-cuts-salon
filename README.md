# Neon Cuts Salon
One-chair booking and queue system. Node, Express, PostgreSQL, live updates (Server-Sent Events), Capacitor Android app.

## 1. Upload to GitHub (phone)
1. Extract the ZIP in your Files app.
2. github.com > New repository. Then Add file > Upload files > choose all the files except the `.github` folder > Commit. Hidden files (`.gitignore`, `.env.example`) are optional.
3. Add file > Create new file. Name it exactly `.github/workflows/apk.yml`, paste the contents of `apk.yml` (copy included beside this README), Commit.

## 2. Deploy website and database (Render)
1. render.com > New > Blueprint > pick your repository.
2. Enter ADMIN_PASSWORD (10+ characters) when asked. Tables are created automatically on start.
3. Your address looks like https://neon-cuts-salon.onrender.com. Customer page is `/`, admin is `/admin.html`.

Free plans sleep when idle, and free databases expire. Check Render's current limits and use a paid database for a real salon.
Backups: use your database provider's backup feature, and download the CSV report from admin regularly (the CSV is not a full backup).
Custom domain: add it in Render, set PUBLIC_URL to it, then print the QR code. Choose the final address before printing.

## 3. Build and install the APK
1. Repository Settings > Secrets and variables > Actions > Variables > new `SERVER_URL` = your https address.
2. Actions tab > Build APK > Run workflow.
3. Open the finished run, download `neon-cuts-apk` (a ZIP), extract it, tap `app-debug.apk`, allow "Install unknown apps".
The app loads your live website, so it needs internet. Each debug build may be signed with a new key: uninstall the old app first.

Release signing is not set up. It needs a private keystore stored as GitHub Actions secrets, never as a repository file.

## 4. WhatsApp Business Cloud API
1. developers.facebook.com > create a Business app > add WhatsApp.
2. In Render set WHATSAPP_TOKEN (permanent system-user token) and WHATSAPP_PHONE_ID.
3. Create and get approval for templates `nc_booked`, `nc_soon`, `nc_ready`, `nc_cancelled`, each with {{1}} = name and {{2}} = token number.
Admin shows whether WhatsApp accepted or rejected each message. "Accepted" does not prove delivery.

## Daily use
Press Start service once; Complete service then brings in the next customer automatically. Points: 1 per full ₹100.

## Not built yet
Reward redemption, offers, birthdays, memberships, ratings and feedback, revenue charts, customer growth statistics, per-customer history screen, Hindi and Assamese, branches, multiple barbers, payments, coupons, push notifications.

## Limits to know
- Phone numbers are not verified by OTP, so someone could book using another person's number.
- Booking history shows only bookings made on that device.
- Download and print buttons work in a browser, not inside the Android app.
