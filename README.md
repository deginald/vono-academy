# Vono Academy

School management for barber schools: time clock, student hours, absence warnings and a director dashboard.

## Pages

| Page | Who uses it |
| --- | --- |
| `index.html` | Everyone: sign in, create an account, reset a password, set up a new school |
| `kiosk.html` | Time clock station, opened by an instructor or the director on a tablet or computer |
| `student.html` | Students: hours, absence warnings, recent days |
| `director.html` | Director and instructors: dashboard, students, time corrections, flags, settings, staff |

## One-time setup

Vono Academy shares the Clinic Rotation Supabase project for now. Every Vono Academy table and function starts with `va_`, so nothing touches Clinic Rotation's tables.

1. **Database.** Running `schema.sql` again after an update is safe: it only adds what's missing. In the Clinic Rotation Supabase project, open **SQL Editor → New query**, paste all of `schema.sql`, and click **Run**.
2. **Connection.** `config.js` already points at that project. If Vono Academy moves to its own project later, paste the new **Project URL** and **anon public key** from **Project Settings → API**.
3. **Sign-in links.** In Supabase, open **Authentication → URL Configuration**. Set **Site URL** to `https://deginald.github.io/vono-academy/` and add the same address under **Redirect URLs**. (Clinic Rotation doesn't use Supabase sign-ins, so this doesn't affect it.)
4. **Sign-up emails.** Supabase's built-in email sender only allows a few emails an hour. That's fine for testing. Before students sign up, connect your own email sender under **Authentication → Emails → SMTP Settings** (for example Resend, which Vono already uses).
5. **GitHub Pages.** In the repo, open **Settings → Pages**, choose **Deploy from a branch**, branch `main`, folder `/ (root)`.

## First steps in the app

1. Create an account with your email, confirm it from your inbox, and sign in.
2. Choose **Create school**. You become the director.
3. In **School settings**, set the semester dates, breaks, the online-hours limit and your classes. Each class day can be **Off**, **In person** or **Online** (with the hours it's worth).
4. In **Students**, add each student with their student ID and email. For students moving over from Discovery Pro, set the **tracking start date** to their first day on Vono Academy, and enter the hours and absence hours they already have.
5. In **Required services**, start with the standard barbering list (or build your own) and enter how many of each are required.
6. In **Staff**, invite instructors by email.
7. Students and instructors create their own accounts with the same email they were added with. They connect automatically.

## How hours are counted

- **Total hours** = hours carried over + every clocked-in minute, with the class's lunch taken out on full days when lunch is deducted automatically.
- **Absence hours** count on scheduled class days in the semester, from the tracking start date: time missing between class start and end. Late arrivals inside the grace period don't count.
- **Warnings** appear at the share of allowed absence hours set in School settings (50%, 75% and 90% to start).
- **Online days** (hybrid classes) add their hours automatically, never count as absences, and stop adding hours once a student reaches the school's online-hours limit. Staff can remove credit for a day (with a reason) and restore it.
- **Breaks** are date ranges. No absences count during a break.
- **Forgotten clock-outs** are closed at the class's auto clock-out time and flagged for review.
- Time records are never deleted. Every correction needs a reason and is saved with who made it and when.

## Time clock kiosk

Set up one shared **time clock login** in **Staff → Time clock login** (username and password). On the tablet or computer, open `https://deginald.github.io/vono-academy/clock/`, sign in with it, and tap **Start full-screen time clock**. That login can only run the time clock. Exiting asks for its password. Changing the password or turning the login off signs out every time clock.

**iPad**
1. Open the clock address in Safari, tap **Share → Add to Home Screen**, then open it from the new icon (it opens full screen).
2. Sign in with the time clock login.
3. Settings → Accessibility → **Guided Access** → On, and set a passcode.
4. With the time clock open, triple-click the top (or Home) button and tap **Start**. The iPad stays on the time clock until someone triple-clicks and enters the passcode.

**Windows computer**
- Quick: make a desktop shortcut with this target (adjust the Chrome path if needed), then sign in once:
  `"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk https://deginald.github.io/vono-academy/clock/`
  It opens full screen with no address bar or tabs. Press Alt+F4 to close it.
- Strongest: Windows **Assigned access** locks a Windows account to that one page. School IT usually sets this up.

## Services

- Instructors log services from **Log services**: pick the student, tap + for each service, save.
- Students see each service's progress on their phone (Services tab).
- A logged entry can be fixed from the student's page (Fix). It needs a reason and is saved in the change history. Nothing is deleted.

## Privacy

Every table has row-level security. Students see only their own records. Instructors and directors see only their own school. Clock-ins and corrections go through database functions that check the person's role.

## Tests

`node tests/calc.test.js` checks the hours and absence math.
