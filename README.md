# Workforce Allocator

**Find, rank and assign the right people for urgent work in seconds, without double-booking anyone.**

HR describes a task. The server ranks **30,000 employees** by skill, free capacity and experience in a few milliseconds, and the best team is assigned in one click. HR can also **search every skill** in the company, store **groups** of people, add **batches of new joiners**, and see a **full history** of every change.

Built with plain HTML/CSS/JavaScript, Node.js + Express and a single SQLite database file.

---

## Contents

1. [Quick start](#1-quick-start)
2. [Demo sign-ins](#2-demo-sign-ins)
3. [How to navigate the website](#3-how-to-navigate-the-website)
4. [What's in this folder](#4-whats-in-this-folder)
5. [Features](#5-features)
6. [Upload to GitHub](#6-upload-to-github)
7. [Commands and settings](#7-commands-and-settings)
8. [Troubleshooting](#8-troubleshooting)

---

## 1. Quick start

**You need:** Node.js **22.13 or newer**. Download the LTS version from https://nodejs.org and install it once.

**Windows**

1. Open this folder and double-click **`START-WINDOWS.bat`**.
   - The first time, it installs Express (needs internet, about 10 seconds).
2. Your browser opens **http://localhost:3000** by itself.
3. **Keep the black window open.** Closing it stops the website.

**Mac / Linux:** run `./start-mac-linux.sh` in a terminal.

**By hand** (any system):

```bash
npm install
npm start        # → http://localhost:3000
```

**The start page:** double-click **`index.html`** in this folder at any time.

- It shows whether the website is running and has an **Open the website** button.
- It also lists the logins and links to the offline UI copy and the docs.

> The database `data/workforce.db` is included and ready, with 30,000 employees, ~300 tasks and 2 sample groups. Nothing needs to be set up.

---

## 2. Demo sign-ins

On the sign-in page, **choose the role first**, then enter the email and password.

| Choose role | Email | Password | Lands on |
| --- | --- | --- | --- |
| **HR** | `hr_admin@company.com` | `admin123` | Create task |
| **Admin** | `admin@company.com` | `Admin@2026` | Dashboard |
| **Employee** | `arjun001@company.com` | `pass123` | My profile |
| **Employee** (team leader) | `priya002@company.com` | `pass123` | My profile, plus the Team leader menu |

The sign-in page also has a **Demo accounts** helper that fills these in for you.

---

## 3. How to navigate the website

### The layout

```
┌───────────────┬──────────────────────────────────────────────────────────┐
│ SIDEBAR       │ TOP BAR: page title · [🔍 Search any skill…] · you · Sign out
│               ├──────────────────────────────────────────────────────────┤
│ Recruiting    │                                                          │
│  + Create task│              MAIN AREA (the page you opened)             │
│  ▢ My tasks   │                                                          │
│  🔍 Skill search                                                         │
│  🕘 History & groups                                                     │
│  👥 Employee directory                                                   │
└───────────────┴──────────────────────────────────────────────────────────┘
```

- The **sidebar** only shows the pages your role may open. On a phone it becomes a menu behind the ☰ button.
- The **top-bar search** (HR and Admin) is on every page. Type a skill and press Enter to jump to Skill search results.
- The address after `#` shows where you are, e.g. `http://localhost:3000/app#/hr/skills`. You can bookmark it and use the browser's Back button.

### HR: page by page

| Sidebar item | What you do there | Where it leads |
| --- | --- | --- |
| **Create task** | Enter a title, tick the required skills (filter by department or search), set team size, workload % per person and minimum experience. Then click **Create task and rank people**. | → **Ranked results** |
| *Ranked results* | The top candidates with a score bar (dark = skills, mid = capacity, light = experience), plus matched and missing skills. Tick people (the best ones are pre-ticked), optionally pick a team leader, then **Assign all**. | → **Task team** |
| **My tasks** | Every task you created, with its status and filled places. **View** opens the team; **Find people** returns to the ranking. | → Task team / Ranked results |
| **Skill search** *(new)* | See below. | → results → **Save as group** → Group page |
| **History & groups** *(new)* | See below. | → Group page |
| **Employee directory** | All 30,000 profiles. Search by name or EMP-ID and filter by department. Read-only for HR. | — |

#### Skill search, step by step

1. Click **Skill search** in the sidebar.
   - With nothing typed you see **all 228 skills as tiles**, each with how many people have it, how many are free and how many are experts.
   - Change *Most people* to *Scarcest first* to spot gaps. Click any tile to search that skill.
2. Type in the big search bar, e.g. `kube`.
   - A list of matching skills appears, each with its people count.
   - Use ↑/↓ and **Enter**, or click a skill. It becomes a chip above the results.
3. Add more skills the same way. With two or more, choose **Any skill** or **All skills**.
4. Typing a word that isn't an exact skill, e.g. `testing`, and pressing **Enter** searches **every skill containing it**. The matched skills are listed; click one to narrow down.
5. Narrow with the filters: **level**, **free capacity** (e.g. *50%+ free*, *On the bench*), **experience**, **department**, **location**.
6. Results are sorted best match first. Green chips are the matched skills with their level (L1–L5).
7. **Tick people**, or use the header box to select the whole page. A bar appears at the bottom → **Save as group**:
   - *Create a new group* → name it, add more people or new joiners → **Create group**, or
   - *Add to an existing group* → choose it → **Continue**.
8. Remove a skill chip with its ✕, or press **Clear all** to go back to the catalogue.

#### History & groups, step by step

1. Click **History & groups**. At the top are four numbers: active groups, memberships, new joiners added and closed tasks.
2. **Groups tab:** each card shows the group's members, new joiners and departments.
   - Search by name, or switch to *Archived* / *All groups*.
   - Click a card to open the **Group page**.
3. **New group** button: give it a name and an optional description, then:
   - **Existing employees** tab: search by name or EMP-ID, *or* pick a skill in *"Or find people by skill…"*. Tick people; they appear under **Selected**.
   - **New joiners** tab: either
     - **Add a new joiner** to fill in a card (name, department, experience, job title, location, shift, email, skills with a level), or
     - **Paste from Excel**: copy rows from Excel or Google Sheets with the columns
       `Name | Department | Job title | Experience | Location | Shift | Skills` (skills separated by `;`, levels like `Java:3`), then click **Add these rows**.
   - The bottom line shows "*n* existing employees + *m* new joiners" → **Create group**.
4. **Add new joiners as a group** button: the same dialog, opened on the New joiners tab. Ideal for a campus batch.
5. **Group page** (open any card):
   - **Members** table: new joiners have a green badge. **Remove** takes someone out of the group but keeps the record (**Show removed**).
   - **Add members** / **Add new joiners** add more people at any time.
   - **Edit** renames the group or changes its description. **Archive** hides it (it can be restored).
   - **Group history**: every change, who made it and when.
   - **Skill coverage**: which skills the group has and how many members have each. Click one to find more people with it.
6. **Timeline tab:** one combined, searchable history of every group change and every task created, completed or cancelled. Filter to *Groups only* or *Tasks only*. Click a name to open that group or task.

### Admin

| Sidebar | What it's for |
| --- | --- |
| **Dashboard** | Head-count, workload bands (bench / partly busy / full), tasks, team leaders, recent audit entries |
| **Users & roles** | Sign-in accounts: change a role (Admin / HR / Employee) or remove a user |
| **Employees** | The directory, with **Edit** on every row: details, team-leader flag, skills and levels |
| **Tasks & teams** | All tasks. Open one to remove members, change the leader or cancel it |
| **Handovers** | Every pending handover; an admin can resolve any of them |
| **Audit log** | Every sign-in, assignment, handover, edit and group change, newest first |
| Recruiting group | Create task, Skill search and History & groups, the same as HR |

### Employee (e.g. Arjun)

| Sidebar | What it's for |
| --- | --- |
| **My profile** | Your details, current workload and tasks |
| **My skills** | Tick your skills, set each level from 1 to 5, set years of experience → **Save skills** |
| **My tasks** | Tasks you're on, with teammates by name. Arjun has one *waiting for handover* |

### Team leader (e.g. Priya)

The same as Employee, plus:

| Sidebar | What it's for |
| --- | --- |
| **Pending handovers** | Someone on your task has been picked for urgent work. Choose a peer from the same department with enough free time → **Hand over**. The work and the workload move to the peer |
| **Mark task complete** | Tasks you lead → **Mark complete** releases everyone's workload |

### Study the screens without running anything

Open **`view/index.html`**. It is a map of every screen for every role, saved as plain HTML + CSS.

- Click a screen, then use its sidebar to move around exactly as in the real app.
- Buttons that open pop-ups (*New group*, *Edit*…) open the saved dialog.
- The black badge in the bottom-left corner takes you back to the map.
- The data is a frozen sample, so nothing is saved.

---

## 4. What's in this folder

```
hackathon/
├── index.html              ← START HERE: double-click to open the start page
├── START-WINDOWS.bat       ← double-click to run the website (Windows)
├── start-mac-linux.sh      ← the same for Mac/Linux
├── README.md               ← this guide
├── package.json            ← project info and npm commands (only dependency: Express)
├── package-lock.json
├── .env.example            ← copy to .env to change settings
├── .gitignore / .gitattributes
├── ci/github-actions-test.yml   ← optional: GitHub runs the tests on every push (see section 6)
│
├── data/
│   ├── workforce.db        ← THE DATABASE (SQLite, ready to use)
│   ├── employees.json      ← source dataset (30,000 people)
│   └── assignments.json    ← source dataset (~300 tasks)
│
├── src/                    ← BACKEND (Node.js + Express)
│   ├── server.js           ← entry point: npm start
│   ├── app.js              ← security, routing, error handling
│   ├── config.js
│   ├── db/                 ← schema.sql, database wrapper, seed/import
│   ├── middleware/auth.js  ← who is signed in, role checks
│   ├── routes/             ← auth, me, employees, tasks, leader, admin, skills, groups
│   ├── services/           ← scoring formula, ranking, task/handover logic
│   └── lib/                ← validation, sessions, passwords, audit, catalogue
│
├── public/                 ← FRONT END (served by the backend)
│   ├── index.html          ← sign-in page
│   ├── app.html            ← app shell (sidebar + top bar)
│   ├── css/styles.css      ← the design system
│   └── js/                 ← app.js (router), core/ (helpers), pages/ (one file per screen)
│
├── scripts/generate-db.js  ← makes the sample dataset
├── test/                   ← 55 automated tests (npm test)
│
├── view/                   ← offline copy of every screen (HTML + CSS) for studying the UI
│   ├── index.html          ← screen map: start here
│   ├── login.html, hr/, admin/, employee/, leader/
│   ├── css/                ← styles.css (same as the app) + view.css
│   └── source/             ← the original HTML files and CSS
│
└── preparation/            ← notes for the hackathon
    ├── summary.md          ← everything built, key numbers, demo script, Q&A
    ├── database.md         ← every table and column, relations, sample SQL
    └── backend.md          ← how requests flow, ranking formula, security, API
```

---

## 5. Features

- **Ranking:** score = 50% skill match (by level 1–5) + 30% free capacity + 20% experience (capped at 15 years). Each result shows the breakdown and the matched and missing skills.
- **No double-booking:**
  - Assignment is all-or-nothing and re-checks capacity at the moment HR clicks.
  - The database itself refuses any workload over 100%.
- **Handover:** a busy person picked for urgent work hands their old task to a same-department peer, chosen by that task's leader.
- **Skill search** *(new)*: one bar across all 228 skills, any/all matching, level, capacity, experience, department and location filters, a skill catalogue, and *Save as group*.
- **History & groups** *(new)*:
  - Stored groups built from existing employees and/or new joiners (including paste from Excel).
  - Each group's history and skill coverage.
  - A combined, searchable timeline of every group change and every task.
- **Roles:** Admin, HR, Employee and Team leader, enforced by the server on every request.
- **Security:**
  - scrypt passwords and signed HttpOnly cookies.
  - A CSRF guard, a strict Content-Security-Policy and parameterised SQL.
- **Accessible, mobile-friendly UI:** keyboard support, labelled controls, screen-reader announcements.

Details: [`preparation/backend.md`](preparation/backend.md) · [`preparation/database.md`](preparation/database.md) · [`preparation/summary.md`](preparation/summary.md)

---

## 6. Upload to GitHub

Everything is already set up for git:

- `.gitignore` keeps out `node_modules/`, `.env` and temporary database files.
- The database `data/workforce.db` **is** included, about 16 MB, well under GitHub's 100 MB limit.

**Option A: GitHub Desktop (no commands)**

1. Install GitHub Desktop from https://desktop.github.com and sign in.
2. Choose **File → Add local repository** → pick this `hackathon` folder → it offers to *create a repository* → **Create repository**.
3. Click **Publish repository**. Untick *Keep this code private* if you want it public → **Publish**.

**Option B: commands**

1. Create an **empty** repository on github.com (no README), e.g. `workforce-allocator`.
2. In this folder, open a terminal (in File Explorer, type `cmd` in the address bar and press Enter), then run:

   ```bash
   git init
   git add .
   git commit -m "Workforce Allocator: skill search, groups & history"
   git branch -M main
   git remote add origin https://github.com/<your-username>/workforce-allocator.git
   git push -u origin main
   ```

After pushing, GitHub shows this README on the repository page.

**Optional, automatic tests on GitHub:** before your first commit, create the folder `.github\workflows` inside this folder and move `ci\github-actions-test.yml` into it, renamed to `test.yml`. In a terminal opened in this folder:

```bat
mkdir .github\workflows
move ci\github-actions-test.yml .github\workflows\test.yml
```

GitHub then runs all 55 tests on every push (see the **Actions** tab).

Anyone can then run the project with:

```bash
git clone https://github.com/<your-username>/workforce-allocator.git
cd workforce-allocator
npm install
npm start
```

---

## 7. Commands and settings

| Command | What it does |
| --- | --- |
| `npm start` | Start the website on http://localhost:3000 |
| `npm test` | Run all 55 automated tests (scoring, ranking, assignment, handover, permissions, validation, generator, performance, skill search, groups & history) |
| `npm run seed` | Delete the database and rebuild it from `data/*.json` |
| `npm run generate` | Make a new 30,000-employee dataset in `data/` |

To change settings, copy `.env.example` to `.env`, or set these variables in your hosting service:

| Setting | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port of the website |
| `SESSION_SECRET` | random at start-up | Long random string that signs sign-in cookies. Set it, or everyone is signed out on restart |
| `SESSION_HOURS` | `8` | How long a sign-in lasts |
| `DB_PATH` | `./data/workforce.db` | Database file |
| `NODE_ENV` | `development` | `production` turns on Secure cookies and hides the demo-account helper |
| `DEMO_HINTS` | `1` | `0` hides the demo-account helper |

---

## 8. Troubleshooting

| Problem | Fix |
| --- | --- |
| "Node.js is not installed" or "version is too old" | Install the LTS version from https://nodejs.org, close the window and double-click `START-WINDOWS.bat` again |
| The browser says *can't reach localhost:3000* | The black window must stay open. Wait a few seconds and refresh |
| `EADDRINUSE` / port 3000 is busy | Another copy is already running: close the other black window. Or set `PORT=3001` in `.env` |
| Signed out after restarting | This is expected without `SESSION_SECRET`. Set one in `.env` |
| Want the original data back | Stop the website and run `npm run seed` |
| `npm install` fails | Check your internet connection or proxy, then try again |
