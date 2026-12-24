# Quest Grade Watch

Get an alert on your computer when a final grade appears on Waterloo's Quest, and on your phone if you want. It works for any course and term, on Windows, macOS and Linux.

> **CS 135: 88**
> Designing Functional Programs grade posted.

If a mark changes while you're still waiting for other grades, the alert shows the old and new marks. You can also leave marks out of alerts.

Quest Grade Watch is unofficial and is not affiliated with the University of Waterloo. You're responsible for following [Waterloo's computing and network guidelines](https://uwaterloo.ca/information-systems-technology/about/policies-standards-and-guidelines/campus-computing-and-network/guidelines-use-waterloo-computing-and-network-resources). Please check no more often than once every 30 minutes.

## Get started

You'll need Windows, macOS or Linux, [Node.js 24 or newer](https://nodejs.org/) with npm, and Google Chrome or Microsoft Edge installed in its usual location. Linux also needs a desktop with notifications, systemd user timers and `notify-send` (`libnotify-bin` on Ubuntu).

1. Open [quest-grade-watch on GitHub](https://github.com/taisirhassan/quest-grade-watch). Choose **Code → Download ZIP**. Extract the ZIP and put the folder somewhere you'll keep it.
2. Open Command Prompt on Windows or Terminal on macOS or Linux. Type `cd ` with a space after it (`cd /d ` on Windows), drag the folder containing `package.json` into the window and press Enter.
3. Run these commands one at a time.

   ```sh
   npm ci
   npm start
   ```

   If you use Git, you can clone the repository instead of downloading the ZIP.

4. Confirm the term or type one like `Fall 2026`. Enter course codes separated by commas, like `CS 135, MATH 137`. Press Enter for all courses.
5. Choose whether to get phone alerts and whether to show marks in notifications. For phone alerts, install the [ntfy app](https://ntfy.sh/), subscribe to the topic shown in the terminal, then press Enter. Watch for a test alert.
6. Sign in to Quest in the browser window and complete any verification prompts. The window closes itself when your grades load. Check the course list in the terminal. You can now close the terminal.

## What happens next

The first check for a term records existing grades without sending grade alerts. **All courses** means the courses listed at that first login. The list stays fixed. Run `npm run setup` again to pick up a course added later.

Your computer checks Quest in the background every 30 minutes. Keep it on, awake, online and signed in to your desktop, even if you only look at phone alerts.

Once every watched course has a final grade, the watcher stops reading Quest. After any remaining alerts go through, it deletes the saved login and removes the schedule. It won't catch later corrections. Temporary codes such as INC, IP and UR don't count as final grades, so it keeps waiting.

**If Quest logs you out**, you'll get a reminder. Sign in again using one of these options.

- **Windows:** double-click `Log in to Quest.cmd` in the project folder.
- **macOS:** double-click `Log in to Quest.command` in the project folder. If macOS blocks it because you downloaded the ZIP, use the next option.
- **Any system:** run `npm start` from the project folder.

**Next term**, run `npm run setup` and choose the new term. This replaces the previous term's watch, including any alerts it hadn't delivered yet.

## Commands

Run these from the folder containing `package.json`.

| Command | What it does |
| --- | --- |
| `npm start` | Set up the first time, sign back in or resume after stopping. |
| `npm run setup` | Choose the term, courses and alert settings again. |
| `npm run status` | Show the schedule, outstanding courses, last successful check, failures, phone topic and log location. |
| `npm run check` | Run one check with the saved login. This contacts Quest if grades are still pending. |
| `npm run test-alert` | Send a test notification without checking Quest. |
| `npm run stop` | Pause scheduled checks. Keep the saved login, grades and settings. |
| `npm run uninstall-watcher` | Remove the schedule and delete the watcher's local data. |

## If alerts stop

Run `npm run status` and look at **Last good**. Moving the project folder or removing the Node.js version used to start the watcher can silently stop checks. From the current folder, run `npm start` with Node.js 24 or newer to register the schedule again.

The watcher reads Quest's grades table. A layout change can break it. If you're in two programs and Quest lists the same term twice, it picks the last one. After four consecutive failed checks, the watcher warns you. Check Quest directly and look in `watch.log` for details.

If the test alert never appeared, allow notifications for **Windows PowerShell** on Windows or **Script Editor** on macOS. On Linux, check that `notify-send` is installed. Then run `npm run test-alert`.

## Your login and grades

Sign in directly on Waterloo's sign-in page. Quest Grade Watch never reads or saves your password. On Quest, it only opens your grades page and picks the term. It changes nothing. It uses a separate browser profile and saves cookies in `session.json` so it can check again. **Anyone with the saved session could open your account while it's valid.** Use a computer you trust.

The browser profile, session, settings, grades and log live in the following folder by default. Keep its contents private.

| System | Data folder |
| --- | --- |
| Windows | `%LOCALAPPDATA%\quest-grade-watch` |
| macOS | `~/Library/Application Support/quest-grade-watch` |
| Linux | `~/.local/state/quest-grade-watch` or `$XDG_STATE_HOME/quest-grade-watch` if set |

**Phone alerts are off by default.** Turning them on sends the course code, course name when available and grade through ntfy.sh, which keeps messages for a few hours. Answer **no** to showing grades to leave marks out of both desktop and phone alerts. The course code and name still go through ntfy.sh. Hiding marks in alerts doesn't remove them from local storage.

Anyone who knows your ntfy topic can subscribe. Keep it secret, including when sharing screenshots of `npm run status`.

**To remove everything locally**, run `npm run uninstall-watcher` before deleting the project folder. Then delete the folder and any downloaded ZIP. If you used ntfy, unsubscribe and clear the messages on your phone. Uninstalling can't recall alerts already sent.

## Contributing

With Node.js 24 or newer and Chrome or Edge installed, run `npm ci` and then `npm test`. This runs the TypeScript checks and Node's test suite against a fake Quest site. It never contacts Quest. Node runs the TypeScript directly, so there's no build step. GitHub Actions also sets `QGW_REAL_SYSTEM=1` to exercise real scheduling and desktop notifications on Windows, macOS and Ubuntu.

## License

[MIT](LICENSE)
