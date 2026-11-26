# Miles To Go setup

## 1. The Google Sheet backend
1. Create a new Google Sheet called **Miles To Go**.
2. Open **Extensions > Apps Script**, delete the sample code, and paste in `Code.gs`.
3. At the top, change `ADMIN_PIN` to your own PIN and save.
4. Open **Project Settings** (gear icon) and set the time zone to yours, so each day unlocks at your midnight.
5. Pick `setup` in the function menu and click **Run**. Approve the permissions. This creates the tabs and a "Miles To Go photos" folder in your Drive.
6. Click **Deploy > New deployment**, choose **Web app**, set **Execute as: Me** and **Who has access: Anyone**, then deploy and copy the web app URL.

## 2. The app
1. In `index.html`, replace `PASTE_YOUR_WEB_APP_URL_HERE` with that URL.
2. Host the folder (index.html, manifest.json, the three icons) on GitHub Pages, Netlify Drop, or wherever you usually put your apps.

## 3. Your writing page
Open your app link with `#josh` on the end (for example `https://you.github.io/miles-to-go/#josh`), enter your PIN, and bookmark it. Tap any date to write the note, add a photo from your camera roll, a song, and a date idea or surprise.

Before you give it to Maria, write today's note and add a handful of backup notes, so she never lands on a blank day.

## 4. Maria's phone
Open the plain link (no `#josh`) in Safari, tap **Share > Add to Home Screen**.

## Updating the backend later
Use **Deploy > Manage deployments**, edit the existing deployment, and choose **New version**. That keeps the same URL.

## Adding albums
Open the **Photos** tab on your writing page.
- **From your phone:** choose any number of photos. They upload a few at a time, so keep the page open until it finishes.
- **From a Google Drive folder:** paste a folder link. Good for big albums. Run it again after adding more photos; ones already placed are skipped.

Each photo goes to a random day, from tomorrow through February 12, that doesn't have a photo yet. A day with a photo but no note borrows one of your backup notes until you write one. To swap a photo on a special day, open that day and tap **Change photo** or **Remove photo**.

Placed photos are shared as "anyone with the link can view," the same as single uploads, so the app can show them. The links aren't listed anywhere.

## If the due date changes
Update `DUE` at the top of both `index.html` and `Code.gs`, then redeploy. If anything was already written or placed on a date past the new due date, your Days tab shows it at the top with a button to move it onto the last open days before the due date.
