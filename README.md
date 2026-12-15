# Vono Academy

School management for barber schools: time clock, student hours, absence warnings and a director dashboard.

## Pages

| Page | Who uses it |
| --- | --- |
| `index.html` | Public landing page at vonoacademy.com (features, Request a demo) |
| `login.html` | Everyone: sign in at vonoacademy.com/login, create an account, reset a password |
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

Set up one shared **time clock login** in **Staff → Time clock login** (username and password). On the tablet or computer, open `https://deginald.github.io/vono-academy/clock`, sign in with it, and tap **Start full-screen time clock**. That login can only run the time clock. Exiting asks for its password. Changing the password or turning the login off signs out every time clock.

**iPad**
1. Open the clock address in Safari, tap **Share → Add to Home Screen**, then open it from the new icon (it opens full screen).
2. Sign in with the time clock login.
3. Settings → Accessibility → **Guided Access** → On, and set a passcode.
4. With the time clock open, triple-click the top (or Home) button and tap **Start**. The iPad stays on the time clock until someone triple-clicks and enters the passcode.

**Windows computer**
- Quick: make a desktop shortcut with this target (adjust the Chrome path if needed), then sign in once:
  `"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk https://deginald.github.io/vono-academy/clock`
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

## Staff logins (username and password, no email)

Staff sign in with a simple username and password. No email is needed and none is sent.

**One-time setup in Supabase**
1. SQL Editor: run `update-simple-logins.sql`.
2. Edge Functions → Deploy a new function → Via Editor. Name it exactly `va-auth`, paste in `supabase/functions/va-auth/index.ts`, and deploy. (Supabase supplies the keys it needs on its own; never put the service_role key in the website files.)

**Using it**
- Staff page → **Add login**: name, username, password (at least 8 characters), and what they can do. "Start from" fills in Instructor, Assistant or Full access, and you can tick or untick anything after.
- Leave "They choose their own password the first time they sign in" ticked, so a starter password like `vono@schoolname` only works once.
- **Reset password** and **Turn off / Turn on** are on each person's row. Turning a login off keeps everything they did.
- Everyone (staff and students) can change their own password under **My account** / **Account**.
- Students still sign in with their email (and can use Forgot password). They can also pick a username under Account and sign in with that instead.
- The sign-in box takes either a username or an email.

What each login can do is enforced in the database, not just hidden on screen. One note: any staff login can still *read* student records through the database; the access choices control which pages they see and which changes they can make.

## Owner dashboard (all schools)

`owner.html` is for the Vono Academy owner only. It lists every school with counts (no student names), sets up new schools and their admin login, unlocks or resets a school admin, keeps private notes, turns a school off or on, and opens **support view** when a school allows it.

**One-time setup**
1. SQL Editor: run `update-owner-lockout.sql` (after `update-simple-logins.sql`).
2. Edge Functions: open `va-auth` and replace its code with the new `supabase/functions/va-auth/index.ts`, then deploy.
3. Authentication → Users → Add user → Create new user: the owner email and password, with **Auto Confirm User** ticked.
4. SQL Editor, with the owner email:
   `insert into public.va_owners (user_id, name) select id, 'Dee King' from auth.users where lower(email) = 'vonosupport@gmail.com' on conflict do nothing;`
5. Sign in on the main page with that email. You land on the owner dashboard.

**Setting up a school:** Schools → Set up a school. Typing the short name fills in `admin-<short>` and `admin@<short>`. Leave "must choose their own password" ticked. Their director does everything else.

**Support view:** the school turns it on from their Staff page (1 day, 2 days or 1 week, with a reason). While it's on, Manage shows **View their screens**. It's read only, and the school sees a list of every page opened. It ends on its own.

**Turning a school off** stops all sign-ins there, including the time clock. Nothing is deleted.

## Lock after wrong passwords

Staff and student logins lock after 5 wrong passwords in a row (School settings → "Lock a login after", 3 to 20). Tries 3 and 4 warn how many are left.
- Staff: unlock or reset on the Staff page. A locked school admin is unlocked by the owner.
- Students: unlock or reset on the student's page. "Forgot password" also unlocks them.
- The time clock login and the owner login never lock.

## Classes, deleting time, graduating and leaving

- **Log services:** when a school has 2 or more classes, pick a class first and the Student list shows only that class. The choice is remembered on each device.
- **Students need a class** when the school has classes. **Change class** on the student's page moves them and notes it in Change history.
- **Delete a time entry:** Time records → Delete. A reason is required. The entry is removed completely and can't be restored. One line stays in Change history saying who deleted which times and why.
- **Leave the school** (student page): Graduated, Dropped, Withdrew, Transferred or Leave of absence, with a date and note.
  - Graduated: can sign in for 30 days, then not.
  - Dropped, Withdrew, Transferred: can't sign in or clock in.
  - Leave of absence: the clock pauses (no absences); **Return** brings them back.
  - **Re-enroll** brings a student back with the hours they earned; the days away don't count as absences.
- **Final summary:** a printable page for the student's file.
- The Students list filters by Enrolled, On leave, Graduated, Dropped / left and All.

## Semesters

School settings → Semesters → **Start a new semester** (name, first day, last day). The current semester is saved to the list, every student's absences start at 0 on the first day, and the absence limit applies again. Nothing is erased: each student's page has a picker to view any past semester's absences, and the Final summary lists absences per semester. Schools without semesters can leave the dates empty; absences then count from each student's start date.

Class changes have a start date. Days before it keep the old class's schedule for hours, lunch and absences.

## Live updates

Run `update-live.sql` once. The student page and the director pages then refresh within a second or two when services are logged, someone clocks in or out, or time records change. They also refresh when the app comes back on screen, and every 2 minutes as a backup. Pages with forms (Log services, School settings, Staff, Required services) and open pop-ups aren't redrawn while in use.

## Notices (write-ups, progress reports, check-ins, Attendance Reporting Notice, dismissal letters)

**One-time setup in Supabase**
1. SQL Editor: run `update-notices.sql`.
2. Edge Functions → Deploy a new function → Via Editor, name it exactly `va-notify`, paste in `supabase/functions/va-notify/index.ts`, deploy.
3. Edge Functions → Secrets: `RESEND_API_KEY`, `EMAIL_FROM` (`Vono Academy <notices@vonoacademy.com>`), and `CRON_SECRET` (the value at the top of the schedule SQL file you were given).
4. SQL Editor: run the schedule SQL file (`update-notices-schedule.sql`). It checks every 10 minutes. **Don't upload that file to GitHub**; it holds the CRON_SECRET.
5. School settings → Notices: letterhead, logo, reply-to email, dismissal letter text, and the automatic notice switches.

**What happens**
- *Check-in*: about an hour after class starts (setting), students who haven't clocked in get a pop-up in the app. Not on online days, breaks, closed days, or for students on leave.
- *Attendance Reporting Notice*: once a student reaches the set % of allowed absence hours (default 75%), once per semester. Emailed as a PDF and shown in the app, where the student types their name to sign.
- *Over the limit*: the Dashboard lists students over the absence limit with **Drop and send dismissal letter** or **Keep enrolled** (with a reason).
- *Write-ups* (student page → Write-up): emailed as a PDF and shown in the app; the student taps "I've read this".
- *Progress reports* (student page, or Students → Send progress reports): pop-up in the app.
- *Excused absences* (student page → Mark excused): a note is required; tick "Don't count toward the limit" when it applies.
- Every notice is listed on the student's page with whether it was emailed, read or signed, and a PDF button for letters.

**Reports** (menu → Reports): monthly hours attended per student, and services progress. Print or download to Excel.

Editing the notice code: change `supabase/functions/va-notify/logic.js` (or `calc.js`), then run `python3 supabase/functions/va-notify/build.py` to rebuild `index.ts` and `notices.js`.
