## v8.9 changes

**Dashboard messages fit phone screens**
- Fixed: on phones, a long one-line message stretched the whole page wider than the screen, so the page zoomed out and messages were cut off on the right. Every message row now stays within the screen width. Long text ends in "..." and a tap opens the full message.
- Same fix for the copies inside sections (Current streaks, Teams competition and others).
- Desktop is unchanged.

**Housekeeping**
- Footer version updated to v8.9.

## v8.8 changes

**Dashboard - MM messages made consistent**
- **All MM wins in a round now share one message**, for example "3 MMs landed · 11 Dec · Team One $36.70 back (back-to-back) · Team Two $48.95 back · Team Four $70.56 back".
- **Each team's note now shows inline in brackets** (season best, back-to-back, 3 in a row). Before, a team with a note got its own longer message and the note was hidden in the compact rows. A team with no note got the short format, so the messages looked different.
- **A record payout** (biggest in IQ2GQ history) still gets its own purple message.

**Housekeeping**
- Footer version updated to v8.8.

## v8.7 changes (includes v8.4, v8.5 and v8.6)

**Dashboard - celebrations and warnings strip (between the Dashboard title and the "season | President" line)**
- **One place for all celebration messages.** They are worked out from the live Sheet each time the Hub opens. Nothing is entered by hand.
- **New messages:**
  - **Career wins:** a member reaches 100, 200, 300 ... wins.
  - **Career picks:** a member reaches 250, 500, 750 ... resulted picks.
  - **Syndicate wins:** the syndicate reaches 1,000, 2,000 ... wins all-time.
  - **Streak milestone:** 10, 15, 20 ... wins in a row (when it is not already an IR or SR).
  - **Best season ever:** a member passes the win total of their best previous season (that season must have 10+ wins).
  - **Record price:** the biggest winning odds in IQ2GQ history.
  - **Personal best price:** a member's biggest winning odds ever ($2.00+, after 20+ career wins).
  - **MM landed:** a team's multi won, with the payout when it is entered. Extra notes for back-to-back MMs, the season's biggest payout and a record payout. All plain MM wins in a round share one message.
  - **Perfect Round:** every pick in the round won.
- **Moved into the strip:** the IR and SR streak banners (previously above the Current streaks tiles, up for the whole streak) and the $2+ winners banner (previously up until the next round was resulted). All $2+ winners in a round share one message.
- **Warning - 3 crashes in a row:** shown in red when a member's own pick loses for the 3rd time in a row ("One more means a Stand Down"). Picks with no result do not break the run. A Stand Down resets the run, the same as the fine rule.
- **Shows for 24 hours at most.** The clock starts the first time each device shows the message (saved in the browser). As a backup, nothing shows for a round dated more than 5 days ago. The Sheet does not record when a result was entered, so one shared clock for all devices would need a change to Results.gs.
- **Order:** most important first. The crash warning is always near the top, so it is never hidden.
- **Size:** 1 or 2 messages show at full size. 3 or more show as thin one-line rows (tap a row to read it in full). 4 rows show, then a "Show N more" button.
- **Dashboard messages use member initials** (for example "IR · AF 9 straight") to keep them short. Records, Stats and Drop a Pick have more space and use full names.

**Copies in the related sections** (same 24-hour clock, so they go at the same time)
- **Dashboard › Current streaks:** streak records, streak milestones and the crash warning. The member's tile also gets a red **!** badge, like the IR and SR badges.
- **Dashboard › Presidential race:** $2+ winners, personal best and record prices (+3 points each).
- **Dashboard › Teams competition:** MMs landed, record payouts and Perfect Rounds.
- **Records › Best winning streaks:** streak records and milestones.
- **Records › Highest winning odds:** record price.
- **Records › $2+ Club:** $2+ winners, personal best and record prices.
- **Stats › All members:** career wins and picks, best season ever and syndicate wins.
- **Drop a Pick:** the crash warning, shown only to that member while they enter their pick.

**Settings (top of the celebrations block in app.js)**
- CELEBRATION_HOURS (24), CELEBRATION_ROUND_DAYS (5), CAREER_WINS_STEP (100), CAREER_PICKS_STEP (250), SYNDICATE_WINS_STEP (1000), STREAK_MILESTONE_MIN (10), SEASON_BEST_MIN (10), PB_ODDS_MIN_WINS (20), CRASH_WARNING_RUN (3), CELEBRATION_COMPACT_FROM (3).

**Housekeeping**
- No Sheet or Apps Script changes. Code.gs untouched.
- Footer version updated to v8.7.

## v8.3 changes

**Dashboard**
- Current streaks and Did you know? now sit on a charcoal background, so the row stands apart from the navy panels around it. Streak colours and the IR / SR highlights are unchanged.

**Housekeeping**
- Footer version updated to v8.3.

## v8.2 changes

**Dashboard - Current streaks and Did you know? (side by side above Insights this year; stacked on phones)**
- **Current streaks:** every member's live winning or losing run in two rows of six tiles, with the date it started. Runs carry across seasons. Picks still waiting on a result (and N/A results) don't break a run, and a Stand Down ends a losing run, matching the fine rule.
- **Individual record (IR):** when a member beats their own best winning run (from 5 straight), their tile turns gold with an IR badge and a gold "Individual record!" banner shows above the tiles.
- **Syndicate record (SR):** when a member beats the longest winning run in IQ2GQ history, their tile turns purple with an SR badge and a crown banner shows above the tiles.
- **Winning streak (longest) / Losing streak (longest):** the syndicate's record holders, shown under the tiles. Same figures as the Records page, so they update themselves when a record falls.
- **Did you know?** replaces the facts that used to go to the WhatsApp group (like the "$1.09 picks" post). Two insights at a time, with "Show other insights" for the next pair. Worked out from the live Sheet every time the Hub opens - nothing to enter by hand. Only forward-looking:
  - **This week's picks:** as soon as a pick is dropped for a round that hasn't started, it gets an insight - the history of that exact price, the member's record in that price range, and how the pick has gone for the syndicate. Weak history is flagged red as **Heads up** so the pick can still be changed. These drop off once the round date arrives.
  - **Trends:** sports and bet types running hot or cold over the last 8 rounds, price ranges doing better or worse this season, MM conversion and MMs lost by a single pick, team MM droughts, member form against their career rate, and career-win milestones.
  - **Streak records (13+ straight wins):** how often members have reached that number before and whether the next pick won or lost, and how far the member is from their individual record. An IR or SR is pinned to the top of the panel until the run ends.

**Housekeeping**
- Footer version updated to v8.2.

## v8.1 changes

**Stats - new Trends sub-tab**
- **Season comparison:** this season against the last five, each cut at the same number of completed rounds.
- **MMs vs money:** winning MMs and MM returns compared across the same seasons.
- **Over / under:** each member's strike rate this season against their own career rate, as a line from most above to most below (small samples shaded).
- **Minimum price what-if:** pick a minimum price ($1.20 to $2.00) to see the estimated effect on returns, for this season and the last five seasons.
- MMs are scored against the team rosters each season actually had (2021/22 onwards). Add each new season's roster to TEAM_ROSTERS_BY_SEASON at the AGM.
- Styled like the AGM report on a light purple background, built for phones.

**Housekeeping**
- Footer version updated to v8.1.

## v8.0 changes

**New Results tab (between Drop a pick and Pick Assistant)**
- **Enter each round's results in the Hub.** Pick a round (defaults to the latest), tap Win / Loss / N/A for each member, then Save round. Results go straight into Raw_Live's Result column. Anyone can save, same as Drop a Pick.
- **Each team card shows its MM status** as you go: MM won, MM lost (naming the MM Killer when only one pick lost, or Tier Crasher when all three did) or how many picks are still waiting.
- **Team payout box** appears when a team's MM wins. Entirely manual: type in the amount from the TAB slip (no estimate is calculated). The payout is saved on the captain's row (first-named member), and any copy on the other two rows for that round is cleared so it's never counted twice.
- **Bet slips:** upload is built but switched off (SHOW_BET_SLIPS in app.js) - slips are handled separately and the Sheet needs no new column.
- **Team MM returns table** under the round: each team's payouts for the chosen round, its syndicate quarter and the season.
- **Round outcome:** once every pick is resulted, a banner shows a Perfect Round or names the Lonesome Loser (only losing pick in the syndicate), and the Lonesome Loser's pick gets a red badge. Saving the round also writes the Lonesome Loser's code into the Sheet's "Lonesome Loser?" column on their own row (previously typed by hand), so Records and the AGM report count it.
- **48-hour lock:** once the last result for a round is in (entered in the Hub or the Sheet), anyone can correct it for 48 hours - the screen shows when corrections close. After that the round's results, and any payout already entered, are locked in the Hub (Results.gs refuses changes). An empty payout can still be added later. The Sheet itself is never locked.
- Drop a pick has a "Round finished? Enter results" link to the new tab.

**$2+ winners get special recognition**
- Gold badge on any $2.00+ pick marked Win on the Results tab.
- Dashboard banner listing the latest round's $2+ winners, with each member's running count for the season. Shows until the next round starts being resulted.
- New "$2+ Club" table on Records: this season, all-time and best odds per member, with a crown for the season leader.

**Dashboard**
- Presidential race table has a new Team column between Member and Pts.

**Backend**
- New Results.gs file in the Drop a Pick Apps Script project, plus two hook lines in PickEntry.gs. Code.gs untouched. Needs a new deployment version.

**Housekeeping**
- Phone bottom bar now fits 7 tabs. Footer version updated to v8.0.

## v7.7 changes

**Fines - the Hub now follows the Spreadsheet's own rule**
- **A fine counts as paid once its amount is in the Raw_Live "Fines" column** (or a paid date is entered). This matches Crash & Financials, which only shows what has been paid. Example: TP's 2 Oct fine had $10 entered with no date and showed as owing; it now shows as paid.
- **Fines still owing** are losses with nothing in the Fines column. The Hub shows the escalation rule's amount for these ($10 per loss in a row, up to $40).
- **Acknowledge payment** writes the amount and today's date, and leaves alone any fine that already has an amount or a date.
- **Undo** now clears both the amount and the date, so the fine goes back to owing in the Hub and in Crash & Financials.
- Removed the "amount not in the Sheet yet" labels, which no longer apply.
- **FineAck.gs updated** in the Drop a Pick Apps Script project (Code.gs untouched) - needs a new deployment version.

**Housekeeping**
- Footer version updated to v7.7.

## v7.6 changes

**AGM Report - auto-written text**
- **Any written section left empty in the AGM Report tab now writes itself from the data.** Your own text in the tab always takes priority; clear a cell to switch that item back to automatic. In the #agm-preview view, automatic text carries an "Auto-written" tag; members never see the tag.
- **A season in four acts = the four quarters** of the syndicate year, using the Sheet's Quarter column (Q1 Aug-Oct, Q2 Nov-Jan, Q3 Feb-Apr, Q4 May-Jul). Each act covers the quarter's strike rate (and change on the quarter before), the standout member, the leading MM team, the best and worst rounds, $2+ winners, and the Presidency race at the end of the quarter. The title follows the race: "sets the pace", "holds on" or "takes control". A quarter still in progress is written as "so far".
- **Moments that shaped the race** are picked from the data: the biggest MM return, the highest-priced winner, the costliest $2+ miss, the shortest odds to fail, and the biggest single-round climb in the Presidency race.
- **Also automatic:** State of IQ2GQ, Season highlights, the Teams and Financial review comments, and each member's "why" line (this season's strike rate and odds against their career, favourite pick record, MM Killers, streaks and $2+ record).
- Nicknames and the season title stay yours to write.

**Housekeeping**
- Footer version updated to v7.6.

## v7.5 changes

**AGM Report - a temporary report section for AGM week**
- **Replaces the PDF Annual Performance Report.** A full report inside the Hub: cover, Season at a glance, State of IQ2GQ, Season highlights, strike rate history, A season in four acts, Presidency standings with key moments, Teams, Member profiles (nickname, stats and the reason for the nickname), Financial review with prize rules, Matters arising from the last AGM, and Syndicate records.
- **Every figure is calculated live from the Sheet** using the Hub's own functions (Presidential race, teams, fines, records), so the report updates itself each week and always matches the rest of the Hub. Comparisons are against the same point last season.
- **Your writing lives in a new "AGM Report" tab** in the Spreadsheet (Type | Key | Title | Text | Who | Status): AGM date, venue, season, President, season title, narratives, highlights, moments, member nicknames and reasons, matters arising and prize rules. Read by the new AgmReport.gs in the Drop a Pick Apps Script project (one line added at the top of doGet); Code.gs untouched.
- **Hidden from members until AGM week.** A gold banner appears on the Dashboard from the agm_start date for agm_days days (default 7), then disappears. Before that, the Hub address + `#agm-preview` opens a private preview, where anything not yet written shows in red.
- **Present mode** shows one section per screen for the AGM (arrow keys, swipe, Esc to close). **Download PDF** prints the report one section per page via the device's Save as PDF.
- **Powder blue, navy and sunshine gold** - used only for the AGM report; the rest of the Hub keeps its own colours.

**Fines - Spreadsheet payments now show in the Hub**
- **Header names are tidied before they're read.** A stray space in the "Date MM / Fine Paid" header made every fine read as unpaid (tested: $460 across 36 fines shown as owing instead of the real $60 across 6). The fines columns are also found by a looser match, and amounts like "$10" read correctly.
- **The Hub re-reads the Sheet quietly** whenever a member comes back to it and whenever Acknowledge payment is opened, so fines paid straight into the Spreadsheet show up without a reload.
- **Fines with no amount in the Sheet yet** are labelled "amount not in the Sheet yet" (the Hub shows the escalation rule's amount) so they aren't mistaken for errors.

**Housekeeping**
- Footer version updated to v7.5.

## v7.4 changes

**Faster, more reliable opening**
- **Opens instantly after the first visit.** The Hub now saves the last Sheet data it loaded on each member's own device. Next time, it opens straight away with that copy (the status line shows how old it is, e.g. "Showing data from 2 hours ago - updating...") and quietly swaps in fresh data once Google answers.
- **No more "Could not load Google Sheet data" on a slow first open.** The Sheet feed comes from Google Apps Script, which can take 10-20 seconds to wake up after a quiet spell and sometimes fails on that first wake-up. Each attempt now has a 25-second time limit and is retried automatically (up to 3 attempts), with "Google Sheets is waking up - still loading..." shown on the loading screen meanwhile.
- **If Google still can't be reached,** members keep seeing the saved copy with its age shown, or - on a first visit with nothing saved - get a Try again button instead of a dead end.
- **Fresh data never interrupts someone mid-task.** If new data arrives while a member is dropping a pick, acknowledging a fine or typing in Search, the page isn't redrawn under them; it picks up the new data on the next screen.
- **Real-world sports files (about 10MB) are no longer re-downloaded on every visit.** The browser now checks with GitHub and only downloads files that have actually changed (they update once a day).
- Code.gs is untouched - all changes are in app.js.

**Housekeeping**
- Footer version updated to v7.4.

## v7.3 changes

**Cleaner phone layout - same content, phones only**
- **Bottom navigation bar on phones.** All six sections (Home, Drop pick, Assistant, Stats, Records, Search) sit in a bar at the bottom of the screen with icons, instead of a tab row that scrolled sideways and hid Records and Search off-screen.
- **Tighter tiles.** The Dashboard's top tiles stay three across, with less padding and better-sized text. Insights this year and Financial position tiles now sit three across instead of one per row; tapping one flips it and opens it to full width so the detail is readable.
- **Records award tiles two across** instead of one per row.
- **Tap a section heading to fold it.** Every Dashboard section with a heading (Presidential race, Teams competition, Recent picks, etc.) folds and unfolds with a tap. All sections start open, so nothing is hidden by default.
- **Lighter styling.** Slimmer header, less padding, and tables sized to fit the screen.
- **Desktop is unchanged.** Every change sits inside a phone-only (640px and narrower) style block, plus a small `applyPhoneLayout()` helper in app.js that adds the nav icons and fold headers.

**Housekeeping**
- Footer version updated to v7.3.

## v7.2 changes

**Acknowledge payment - new button on the Outstanding fines tile**
- **Members can now mark their fines as paid directly in the Hub**, instead of editing the Spreadsheet. Flip the Outstanding fines tile on the Dashboard, tap Acknowledge payment, tap your own 2-letter code (same team-coloured tiles as Drop a Pick), tick the fines you've paid and confirm.
- **The member grid shows who owes what** - each tile shows that member's total owing, or "All square". Members with nothing owing are dimmed but still tappable, so a mistaken payment can still be reached and undone.
- **What it writes to Raw_Live:** today's date into "Date MM / Fine Paid" and, only if that cell is empty, the fine amount into "Fines". An amount already entered by hand is never overwritten, and a fine already marked as paid is left alone.
- **Undo in the Hub.** Every fine paid this season has an Undo button, which clears "Date MM / Fine Paid" only - the amount stays as the record of what was owed.
- **Tiles update straight away.** Outstanding fines, Gross revenue and YTD position all refresh the moment a payment is recorded or undone, without reloading the Sheet data.
- **Phone back button works through the flow** - back from a member's fines returns to the member grid, then to the Dashboard, same as Drop a Pick.
- **Backend is a new file, FineAck.gs, in the existing Drop a Pick Apps Script project** - Code.gs is untouched. PickEntry.gs gains two lines at the top of doPost that hand fine payments to FineAck.gs and leave Drop a Pick submissions exactly as before. Rows are found by member code + round date, matching columns by header name rather than position, and writes are locked so two payments at the same moment can't clash. `testFineAckSetup()` can be run from the editor as a read-only check that every column is found.
- **Identity:** anyone can currently select any member, the same trust model as Drop a Pick. Once the Hub moves behind Cloudflare Access, the member grid can be skipped so each member only sees and acknowledges their own fines.

**Housekeeping**
- Footer version updated to v7.2.

## v5.0 changes

**Drop a Pick - new tab**
- **Members can now enter their own picks directly in the Hub**, instead of the previous manual process. Tap your own 2-letter code (tiles grouped and colour-coded by team) to identify yourself - no login.
- **Sport auto-suggests, but only when it's genuinely safe to guess.** If a Pick's own history has always been tagged the same Sport, it pre-fills (still editable). If that Pick's history is split across more than one Sport - or it's never been picked before - it's left blank for you to choose, rather than risk a wrong guess.
- **Search-select for Pick, Bet type and Sport**, ranked by how often each option has actually been picked before (not alphabetically) - so a constantly-picked team like NZ Warriors surfaces before a rarely-used, alphabetically-earlier entry. Pick and Bet type let you add something new if it's not on the list yet; Sport doesn't, since it has to match a valid value for the rest of the Hub to make sense of it.
- **"Change your mind" flow.** If you already have a pick recorded for the current round, the Hub shows it to you and asks for explicit confirmation before letting you replace it - it will never silently overwrite an existing pick.
- **Backend is a genuinely new, separate Apps Script Web App** (not part of the existing Code.gs API), writing directly into Raw_Live by finding your existing pre-populated row for the current round - it never creates new rows. Fixed a real partial-write bug during testing (the four fields were being written as four separate commands; if anything interrupted execution between them, some fields would land and others wouldn't) by switching to a single atomic write.
- **Date is worked out automatically** - defaults to the current week's Friday round, rolling forward the moment it becomes Saturday.

**Real-world sports data**
- **EPL, NFL, NRL and Super Rugby now refresh automatically every day**, instead of relying on manually re-downloading a spreadsheet whenever someone remembered to. A scheduled job pulls fresh results from a live sports-data API and merges in anything new.
- **AFL and NPC have real-world data for the first time ever** - previously Worth Watching and Rate Your Pick could only use the syndicate's own pick history for these two sports, with no actual match data behind them at all. Both now feed into Worth Watching's patterns and Rate Your Pick's signals exactly like the other four sports.
- **Fixed: NRL and Super Rugby team names were silently split across multiple spellings** (e.g. "Cronulla Sharks" vs "Cronulla-Sutherland Sharks"), fragmenting a team's real history across two names that never matched each other. Cleaned up in the existing data and prevented going forward.
- **Fixed: overlapping automation runs could double-write the same games as duplicates.** A concurrency guard now stops two runs from ever executing at the same time.

**Pick Assistant**
- **Fixed: pending picks (no result yet) were quietly dragging down success rates**, since they were counted the same as a loss until they resolved. Genuinely strong patterns could get filtered out or under-ranked while a pick was still open. Now excluded until resolved.
- **Fixed: a negative point start ("-6.5") and a positive one ("6.5") were being treated as the same bet.** The two are opposite situations (favourite vs underdog) - fixed the parsing and corrected the pooling direction so "or lower" and "or higher" now mean the right thing for each.
- **Rate Your Pick now compares against the same bet type at a similar price**, not just any bet in the same sport - previously a Point Starts bet could get compared against unrelated Totals or H2H bets just because the odds happened to match.
- **Rate Your Pick now shows a real-world winning-margin signal for point-start bets** - "how often has this team actually won by enough to cover this line", computed from real scorelines, separate from whether the syndicate has personally bet this exact line before.
- **Worth Watching options now rotate weekly among near-tied patterns**, instead of the single highest-rated pattern permanently crowding out everything else - seeded by calendar week, so it changes on a fixed schedule rather than randomly.

**Records / List of Honour**
- **Presidents & Benson redesigned as a swipeable year dial**, spanning every syndicate term - president, honorific, Benson (last place), and AGM venue/activity/immunity winner where known.
- **Records reworked as an actual award system** - ribbon medals for odds and streak records, laurel medals (green for achievements, red for records nobody wants) for individual member records, and seals for whole-syndicate events. All-time flips to gold on the back, tone carried through as colour rather than background.
- **New "Highest earning team" record**, using gross MM earnings (not the same figure as the Team Winnings Tally table, which nets out stake) - current season plus the single best team-in-a-season since 2021/22, since teams reshuffle every year and a cumulative total across different rosters would be misleading.
- **Fixed: the Dashboard's President line was pulling rank 1 off the Presidential Race table** - President is a fixed role for the whole term, unrelated to leaderboard standing. Now reads from the same president data as the year dial.
- **Fixed: a real losing-streak bug** - the season face of Longest Losing/Winning Streak could surface a stale streak from a member who hadn't picked in years, since it wasn't checking whether their last pick was actually recent.
- Renamed "Tier Crashers" to "Tier Killers" to match the syndicate's actual terminology.

**Housekeeping**
- Cache-busting for `styles.css` and `app.js` is already fully automatic (`Date.now()` in `index.html`, not a manually-bumped number) - nothing to do there. The footer version label itself is the one thing that's still manual; updated to v5.0 alongside this release.
