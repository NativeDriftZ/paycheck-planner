# Paycheck Planner: setup

Paycheck Planner is an installable web app. Once it's online, you install it from your browser and it opens in its own window with its own icon, like any other app. It works offline. With Firebase connected, your numbers sync between your phone and computer.

Setup takes about 15 minutes, once (plus 5 minutes for the optional email bill finder). Everything here is free.

---

## Part 1: Create the sync database (Firebase)

1. Go to **https://console.firebase.google.com**, sign in with a Google account, and click **Create a project**. Name it `paycheck-planner`. You can turn off Google Analytics. Click **Create**.

2. **Turn on the database.** In the left menu, open **Build → Firestore Database** and click **Create database**.
   - Pick a location near you and click **Next**.
   - Choose **Start in production mode** and click **Create**.
   - Open the **Rules** tab. Replace everything with the contents of `firestore.rules` from this folder, then click **Publish**.

3. **Turn on sign-in.** Open **Build → Authentication** and click **Get started**. Under **Sign-in method**, enable:
   - **Email/Password**: turn on the first switch and click Save.
   - **Google** (optional, for one-click sign-in): turn it on, pick your support email and click Save.

4. **Get your app settings.**
   - Click the gear icon next to **Project Overview**, then **Project settings**.
   - Under **Your apps**, click the **</>** (Web) icon, name it `Paycheck Planner` and click **Register app**. Leave Firebase Hosting unticked.
   - You'll see a block of code containing `const firebaseConfig = { apiKey: "...", ... }`.
   - Open `config.js` from this folder in Notepad or TextEdit and copy each value into the matching line. Save the file.

   These values aren't secret. Firebase web settings are designed to be public. Your data is protected by sign-in and the database rules from step 2.

---

## Part 2: Put the app online (GitHub Pages)

5. Go to **https://github.com** and sign up or sign in.
6. Click **+** (top right), then **New repository**. Name it `paycheck-planner`, choose **Public**, and click **Create repository**.
7. **Upload the files.**
   - First, **extract the zip**. On Windows, right-click `paycheck-planner.zip` → **Extract All…** → **Extract**. On Mac, double-click it. Don't drag files from inside the zip itself, or GitHub fails with "Something went really wrong, and we can't process that file."
   - On GitHub, click **uploading an existing file** (or **Add file → Upload files**).
   - Open the extracted `paycheck-planner` folder, select all 12 files inside it (Ctrl+A on Windows, Cmd+A on Mac) and drag them onto the GitHub page. Drag the files, not the folder.
   - Wait until every file is listed under the drop area, then click **Commit changes**.
8. Open **Settings → Pages**. Under **Branch**, choose `main` and `/ (root)` and click **Save**. After a minute or two the page shows your address:
   `https://YOUR-USERNAME.github.io/paycheck-planner/`
9. **Allow that address to sign in.** Back in Firebase, go to **Authentication → Settings → Authorized domains**, click **Add domain**, and enter `YOUR-USERNAME.github.io`.

Only the app's code is public. Your financial data lives in your Firebase database, and only your signed-in account can read it.

---

## Part 3: Install it

Open your address and sign in. Then:

- **Windows / Mac (Chrome or Edge):** click the install icon at the right end of the address bar, or use **Settings → Install** inside the app. It goes into your Start menu or Applications folder. Right-click it to pin it to the taskbar or Dock.
- **iPhone:** open the address in **Safari**, tap **Share → Add to Home Screen**.
- **Android:** open it in **Chrome**, tap **⋮ → Add to Home screen → Install**.

Sign in with the same account everywhere and your entries stay in sync. Changes you make offline sync when you're back online.

---

---

## Part 4 (optional): Find bills in your email automatically

A small script in your own Gmail checks for bill emails every 3 hours. It reads the company, amount and due date, and lists each bill under **New bills found** on the Overview. You tap **Apply** to update the matching bill (for example, this month's Electric amount) or add it as a new bill. Nothing changes until you approve it.

**Privacy:** the script runs inside your Google account. It never stores passwords, and it sends only the company name, amount, due date and subject line to your own Firebase database.

**How it finds bills:**
- It searches emails from the last 14 days that use bill wording ("amount due", "payment due", "your bill is ready" and similar), plus every email from anyone you list as a forwarder (a family member, partner or roommate who sends bills on to you).
- It also checks senders you've already approved, so it gets better as you use it.
- It unwraps forwarded emails to find the real company, and skips payment receipts, shipping notices and anything without a dollar amount.
- Each email is checked once. It gets a Gmail label, **Paycheck Planner/Checked**.

### Setup (about 5 minutes)

1. In the planner, open **Settings → Email bill finder** and click **Copy** next to "Your account ID".
2. Go to **https://script.google.com**, signed in with the **same Google account you used to create the Firebase project**. Click **New project** and rename it `Paycheck Planner bill finder` (top left).
3. **Add the code.** In GitHub, open `gmail-bill-finder/Code.gs` and click **Copy raw file** (the copy icon above the code). In Apps Script, select everything in `Code.gs`, delete it, and paste.
4. **Add the permissions file.**
   - Click **Project Settings** (the gear on the left) and tick **Show "appsscript.json" manifest file in editor**.
   - Go back to **Editor** (the `< >` icon) and open `appsscript.json`.
   - Replace its contents with `gmail-bill-finder/appsscript.json` from GitHub.
5. **Fill in your settings** at the top of `Code.gs`:
   - `PLANNER_USER_ID: "paste your account ID here",`
   - `FORWARDERS: ["forwarder@example.com"],` (the email addresses of anyone who forwards bills to you; leave as `[]` if no one does)

   Click **Save** (the disk icon).
6. **Run it once.** In the toolbar, pick **setup** from the function dropdown and click **Run**.
   - Google asks for permission. Click **Review permissions**, then choose your account.
   - You'll see "Google hasn't verified this app". That's normal for a script you wrote yourself. Click **Advanced → Go to Paycheck Planner bill finder (unsafe) → Allow**.
7. The **Execution log** should say *"All set. Found N bill(s)..."*. Open the planner to review them.

It now runs every 3 hours by itself. **Settings → Email bill finder** shows when it last checked. To turn it off, pick **stop** from the dropdown and click **Run**.

**If your Gmail isn't the account that owns Firebase:** in Firebase, go to **Project settings → Users and permissions → Add member**, add your Gmail address with the **Editor** role, and then do step 2 with your Gmail.

**If the log shows "Couldn't read your planner (403)":** the Google account running the script doesn't have access to the Firebase project. See the note above.

## Updating the app later

Upload changed files to the GitHub repository (or ask Claude to push them). Also change the version in `sw.js` (`pp-v3` to `pp-v4`, and so on). Open copies of the app then show **"A new version of Paycheck Planner is ready"** with a **Reload** button.

## Backups

**Settings → Download backup** saves everything to a `.json` file. **Load backup** brings it back. Do this now and then for peace of mind.

## Using it without sync

If `config.js` is left blank, the app still works, but data stays on each device. You can also tap **Use without syncing on this device** on the sign-in screen.
