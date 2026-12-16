# Bid Desk

*Signal and Engine · Application specification · California K–12 · December 16, 2026*

Each morning, a contractor gets a shortlist of California school jobs worth quoting. The app flags changed terms and asks only for decisions that still need a person.

## Product brief

### The first question

“Which California school projects have work we can quote, and what could knock us out before the bid is due?”

Start with a specialty contractor that supplies stage rigging, drapes, theatrical lighting and audiovisual (AV) systems. A school may call the project a multipurpose room renovation. The useful clue may be on one drawing.

### A real job the app should catch

> East Whittier City School District · BYR23-015 · Historical replay
>
> **Who carries the cost of power for the projectors?**
>
> The [Granada specification, p. 2](https://4.files.edl.io/214a/04/06/23/213650-7414f1ee-3009-4f83-baaa-b82697f944dc.pdf#page=2) assigns power to the owner’s electrical contractor. Two days before bids were due, [Addendum 1, p. 2](https://4.files.edl.io/d677/04/26/23/214451-9de58d8b-1e66-429f-a621-681843e24726.pdf#page=2) put it on the contractor across all sites.
>
> The [bid package, p. 83](https://4.files.edl.io/9f16/04/06/23/211602-949b07b6-11f4-4e9d-96e8-fa6775297473.pdf#page=83) gives addenda priority over specifications. The answer still leaves the split between the prime and our AV crew open.
>
> **Should I open an internal electrical review?** Either way, you’ll still need to confirm who carries that cost.

The district documents are real. The contractor, internal workflow and decisions in this example are illustrative. One click should open either source at the passage in question.

### What the first release hands over

The desktop app delivers a brief for each new or changed opportunity and a queue of decisions. Each brief links to the documents and includes an estimator’s checklist. A receipt shows what the app checked.

An estimator can pursue, watch or pass. Only an operations manager can turn a repeated decision into a standing rule. A single person can try both roles in a clearly marked demo.

Version one stops before pricing, requesting quotes, contacting a district or submitting a bid. The engineering specification will cover implementation choices.

## Can we get the documents?

Yes. A pilot can run on public documents alone. Check each attachment separately, even on a district site that has worked before.

### What opened without a login or fee

| District and example | What the public reader returned |
| --- | --- |
| [Alum Rock Union Elementary](https://www.arusd.org/departments/business-services/purchasing/bids) | A 39-page [tree services RFP](https://www.arusd.org/fs/resource-manager/view/50165c96-fbb5-4853-a7f9-82cc8fae98d6) and [three-page Q&A](https://www.arusd.org/fs/resource-manager/view/bdcf9428-c6ca-4473-8473-ae520de03e6b) opened. A separate [summer RFP](https://www.arusd.org/fs/resource-manager/view/a383da6f-b278-4867-9081-0359055e61b8) had an [addendum](https://www.arusd.org/fs/resource-manager/view/487745a6-feaf-43e1-8891-58c13393977e) and a [clarification](https://www.arusd.org/fs/resource-manager/view/2c5763a6-0855-41d0-aac8-7b6b4d5fbb86) about which pages to submit. |
| [Campbell Union High](https://www.cuhsd.org/apps/pages/index.jsp?pREC_ID=1131846&type=d&uREC_ID=622549) | All eight main links for Boynton’s 2025 fire alarm bid opened, including the [346-page manual](https://4.files.edl.io/c25a/04/03/25/131111-229232e6-a4db-4b87-a8e7-dd52f860bff0.pdf), [433-page specifications](https://4.files.edl.io/2c23/03/27/25/201318-21970518-1842-4582-9075-6e9465a5591b.pdf), [drawings](https://4.files.edl.io/fcbf/03/27/25/201328-89b40731-e92c-48c2-96b1-aad836540942.pdf) and addenda [1](https://4.files.edl.io/f109/04/22/25/150928-dd8960c8-d1bd-459a-a1b1-90ad2bec1851.pdf) and [2](https://4.files.edl.io/92f0/04/22/25/153236-05893bfb-4227-4825-ad30-524f48fc3bbd.pdf). Historical drawings sit separately. |
| [East Whittier City](https://www.ewcsd.org/apps/pages/index.jsp?pREC_ID=1838317&type=d&uREC_ID=524946) | The [214-page technology bid](https://4.files.edl.io/9f16/04/06/23/211602-949b07b6-11f4-4e9d-96e8-fa6775297473.pdf), [Granada AV plans](https://4.files.edl.io/4c5c/04/06/23/211642-e7ab6e05-04c1-4137-a1e4-cce600e36d4e.pdf) and [specification](https://4.files.edl.io/214a/04/06/23/213650-7414f1ee-3009-4f83-baaa-b82697f944dc.pdf), plus [Addendum 1](https://4.files.edl.io/d677/04/26/23/214451-9de58d8b-1e66-429f-a621-681843e24726.pdf). A separate [cabling RFP](https://4.files.edl.io/db94/10/23/24/203455-59eff582-79fd-4e3b-9461-e19ed1e45ff2.pdf) also had a public [amendment](https://4.files.edl.io/7e06/11/06/24/205635-dc044c9b-ce27-4f0a-ae8b-ccee13c4a294.pdf). |
| [Pacific Grove Unified](https://www.pgusd.org/Parents--Community/Facilities/BID-OPPORTUNITIES/) | For the December 17, 2026 bid, the [notice](https://d16k74nzx9emoe.cloudfront.net/acec2f5e-ffec-4dcf-b5ae-b5c53824313e/AE-B505%20PGAS%20Site%20Improvements%20NOTICE%20CALLING%20FOR%20BIDS.pdf), [first addendum](https://d16k74nzx9emoe.cloudfront.net/8ebb452f-a1e0-4e5a-9545-eda454ef0945/AE-B505%20PGAS%20Site%20Improvement%20-%20Addendum%2001%20-1.pdf) and [second addendum](https://d16k74nzx9emoe.cloudfront.net/27bb719f-ac55-4970-b1a1-e95e1b94cfa0/Addendum%2002%20-%20PGAE%20Site%20Improvements.pdf) opened. The manual and plans remain unverified. The cause is unknown. |

### Where an unattended run must stop

| Access | What the publisher says |
| --- | --- |
| Free account | [San Diego Unified](https://www.sandiegounified.org/cms/One.aspx?pageId=31520647&portalId=27850881) offers free digital plans and specifications. Its plan room requires registration to download them. |
| Request by email | [El Monte Union High](https://www.emuhsd.org/bids) lists dates for Arroyo High’s new theatre. A bidder must request access before receiving the Procore download link. |
| Fee and account | [Lemon Grove](https://www.lemongrovesd.net/apps/pages/index.jsp?pREC_ID=1678286&type=d&uREC_ID=1216043) allows a free preview. QuestCDN requires registration and a payment to download plans and specifications. |
| Depends on the file | [PlanetBids](https://home.planetbids.com/product/vendors) lets agencies choose which documents require a login. Public reading and participation have separate rules. |

### What the evidence supports

The December 16, 2026 check found 31 readable PDFs across ten test cases. Most are historical. The sample cannot predict statewide coverage or reliability for an unattended app. The companion case file lists the URLs and the checks to run.

Start with district purchasing and facilities pages. Use the [state directory](https://www.cde.ca.gov/ds/si/ds/pubschls.asp) to find additional districts. Retest each source signed out. Retain useful notice-only sources. Never treat a public download as proof of plan holder status or eligibility.

## The estimator’s morning

Open to the next deadline that could cost the company the job. A mandatory walk tomorrow outranks a large bid due next month. Show a change that needs attention as soon as the app detects it.

### Set up once

Choose districts or paste their bid pages. Set trades, area, prime or subcontractor role, lead time, owner and backup. Record known qualifications with dates and sources. Leave missing information unknown. A demo profile must stay separate from the company’s real record.

Choose **Check now** for one link, packet or watchlist, or **Overnight** for a recurring report by 6 a.m. Pacific. Both modes use the same checks. Ask only questions that affect routing. Keep unanswered items visible.

### Four views

| View | What the user sees and does |
| --- | --- |
| Today | See urgent actions first, then changed and new jobs. Each row gives the district, site, title, trade clue, next event, owner and access gap. Filter by role, geography or status. See source outages even on a quiet day. |
| Bid brief | Open the exact page or drawing behind a fact. Compare versions side by side. Download a linked summary and checklist. Assign an owner and record Pursue, Watch or Pass with a reason. |
| Decisions | See the rule or gap, supporting passages, consequences, safe interim action and reply deadline. Choose an action, enter another answer or correct the evidence. A decision updates just the affected work. |
| Operations | Review repeated exceptions, see which prior jobs a rule would change, and inspect the receipt for any run. Only the manager may publish or withdraw a rule. |

### What goes in a bid brief

Identify the solicitation, district, campuses, source, latest revision and last successful check. Show the matched work by site, base bid or alternate, and who furnishes or installs it. Separate prime requirements from subcontractor requirements. Distinguish the total project estimate from the value of our work.

List walks, prequalification, questions, substitutions, quote deadlines, submission and opening as separate events. Preserve local time and delivery instructions. Include named license requirements, bonds, insurance, forms, signatures and addendum acknowledgments when the documents specify them.

End with a recommended next action and reason. Give each open item an owner, a due date if known and a link to the evidence. Keep the recommendation separate from the human decision.

## Which jobs need attention

Screen for scope first. Then check whether there is a way to pursue it. A missed requirement for prime bidders may still leave a path for a specialty subcontractor.

### A project that looks open

> El Monte Union High · [Arroyo High School, RFQ 2026-27-BV1](https://www.emuhsd.org/bids) · December 16, 2026
>
> **New theatre bids are due January 14, 2027. Two earlier dates have passed.**
>
> The district lists a mandatory walk on November 12 and a prequalification cutoff on December 15. The bid set requires an emailed access request.
>
> **Verify who attended and applied.** If we plan to quote to a prime, check that route separately. The public notice alone cannot establish our eligibility or our quote deadline.

### Recommend one next step

| Recommendation | When to use it |
| --- | --- |
| Review for estimate | The documents identify work we do, the project fits our territory and the checked requirements show no known blocker for this role. Link to the scope. |
| Resolve a question | A missing plan, uncertain requirement, unconfirmed walk or conflict could change the decision. Show the narrowest question that would settle it. Keep working on unrelated items. |
| Explore as a sub | A broader contract includes our trade. Identify likely packages and any published plan holders. Avoid assuming a listed firm is bidding. Keep the district deadline separate from a prime’s quote deadline. |
| Recommend pass | Cite the verified exclusion or explicit mismatch with our profile. Keep the item searchable. A missing file or weak title match can never justify a pass. |

### Keep watching after the first decision

Check watched pages nightly. As a pilot default, refresh open jobs every four hours while the app is running. Include passed jobs through close. Show the last success and next planned check. A canceled bid stops reminders. A rebid links back to the prior round and gets a fresh review.

When scope, dates or conditions change, show old and new evidence. Reopen only affected decisions and update reminders. Alert the owner once per material change. If a reply is overdue, mark it late and notify the backup owner. Silence leaves the issue open. Policy review must never delay today’s job.

## How a run works

As in [Sleep On It](https://github.com/rbriski/sleep-on-it/blob/main/docs/how-it-works.md), each AI clerk gets one job in a fresh call. Code selects the next step, manages deadlines and enforces rules. Temporal keeps progress through pauses and restarts.

### Work in parallel, then check the result

| Step | Input and expected result |
| --- | --- |
| 1   Discover | Check district sources for RFPs, bids, qualifications and updates. Confirm leads against an official posting. Match on district, type, number, project and round. Flag uncertain matches. |
| 2   Collect | For each opportunity, inventory linked files and documents named inside them. Record the URL, retrieval time and version. Reuse unchanged files. Read pages, PDFs and files in ZIPs. Try text recognition on scans. Flag unreadable sheets and unsupported formats. |
| 3   Read | Give a reader one page or drawing and one question. Return a claim with the exact passage or marked region, file version, site, page and sheet or section. Look inside multipurpose room and modernization packages even when the title omits the trade. |
| 4   Verify | Code checks each quote against the source. Another clerk tests support. Compare like sites, roles and events. Ask a stronger model to recheck conflicts. Use stated precedence or surface both passages. |
| 5   Recheck | Compare the brief with the required checklist. Look for missing items on official sources. Stop on no progress, user request, deadline or budget limit. Mark unchecked items and say what ended the search. |
| 6   Publish | Draft from verified claims. Check each factual sentence against its sources. Repair once, then replace unsupported claims with an explicit gap. Apply approved rules to verified facts. Publish partial results while independent work continues. |

### No silent gaps

Use a clean session and respect access restrictions. Never log in to a procurement site, pay, send a request or bypass a gate. Treat downloaded material as evidence only. Users may attach files they already have permission to use. Label them separately.

A project can have a public notice, a paid plan set and an unreadable addendum. Show each file’s status. Distinguish “all identified files checked” from “partial,” “notice only” and “source unavailable.” A failed fetch, excerpt or empty viewer leaves an open gap. It never proves a requirement is absent.

Use the operator’s AI account with a run budget. Resume without repeating completed checks. Show missed checks and recheck urgent dates first. Never count an offline interval as monitored time.

## When a decision repeats

The first answer settles one case. The second matching human decision on a different job opens one proposal for the operations manager. New cases still go to a person until approval.

### What counts as the same call

Record who decided, when, the evidence they saw, the rule in force, the action, their reason and the outcome when known. Ask the estimator to confirm a short reason they can edit. Keep their original words.

Match within one company and policy version. Require the same role, trade, decision type, material conditions, chosen action and reason. Ask a reviewer to confirm ambiguous matches. Wording alone is insufficient. Count decisions by the same or different authorized estimators.

One district bid with 13 campuses counts once. Reprocessing a file, correcting a click, revising the same project or replaying a test adds no votes. Count only the latest valid human answer per job. Automated actions never count. Recalculate if a correction removes an example.

### The manager’s inbox

| Event | Required behavior |
| --- | --- |
| Second match | Create one proposal and notify the manager in the app. Show both cases, source passages, reasons, proposed conditions, action, exclusions and any contrary decisions. Attach later matches to that proposal. |
| Disagreement | If comparable cases had different outcomes or important facts are missing, ask the manager to identify the difference. Keep asking a human until the conflict is resolved. |
| Review | Replay the proposed rule on prior cases, including near misses. Show changed actions, missed risks and estimated calls saved. The manager may edit and retest, approve, defer, reject or keep it manual. Block approval on unexamined conflicts. |
| Approval | Save a version with its author, rationale, scope and effective time. Apply it prospectively. Each automated action links to the rule, the approver and the evidence. Never rewrite a previous decision. |
| Rejection or reversal | Keep the existing policy. Suppress duplicate prompts after rejection until material evidence changes. An override pauses the disputed rule for review. Rollback restores the prior version and lists affected open jobs. |

### Limits on what the app can learn

A manager may automate internal assignment, tagging and reminders. A policy cannot settle disputed scope, waive a requirement, certify eligibility, change a source deadline, authorize spending or make the final bid decision. A factual correction becomes a test, never a vote for policy.

## The third job

The demo should show one question disappearing on the third job. The cost risk must remain visible. Use the real East Whittier documents for the first case and label the other jobs as simulations.

### The decision the manager sees

> Two decisions · Two independent jobs · Proposed rule
>
> **Send changes in AV power scope to electrical estimating.**
>
> On both California school jobs we were the AV subcontractor. An amendment moved power from the owner’s side to the contractor without naming the responsible trade. The estimator wanted a second look to avoid missing that cost.
>
> **Apply only when all those conditions hold.** Open one internal task per job. Keep the cost split unresolved. Never request an outside price.

### Replay before approval

| Test input | Expected result |
| --- | --- |
| A · East Whittier | Show [the original scope](https://4.files.edl.io/214a/04/06/23/213650-7414f1ee-3009-4f83-baaa-b82697f944dc.pdf#page=2) and [answers 9–11](https://4.files.edl.io/d677/04/26/23/214451-9de58d8b-1e66-429f-a621-681843e24726.pdf#page=2). Save the estimator’s one-time referral. The April 18 question cutoff had passed when the April 26 addendum appeared. Flag the [April 28 bid deadline](https://4.files.edl.io/9f16/04/06/23/211602-949b07b6-11f4-4e9d-96e8-fa6775297473.pdf#page=10). |
| B · Another job | The same estimator chooses the same route for the same reason. Create one proposal. A duplicate download of either packet must leave the count at two. |
| C · Still pending | Ask the estimator again. Compare the same job in a separate replay with the proposed rule approved. |
| C · After approval | Create the task once. Show who approved rule 1 and why it matched. The estimator still owns the bid decision. |
| D and E · Near misses | When the owner keeps power, the rule does nothing. When the amendment is missing, ask for it. Neither case gets an automatic referral. |
| F · Reversed | Withdraw the rule. A fresh match asks the estimator again. Earlier actions retain the exact rule version that produced them. |

### Two kinds of improvement

A manager changes how the business handles a verified situation. A better reader improves which situations the app can recognize. Keep those changes separate. To compare readers, hold the rules fixed. To compare rules, hold the facts fixed. Replays must never create live work.

## What counts as working

The pilot succeeds if estimators spend less time screening jobs and still catch the work, deadlines and changes they would have caught by hand.

### Start with a reproducible test

Use **Bid-Desk-Cases.json**. It contains ten source cases, 31 PDF links, four access checks and a synthetic manager replay. Preserve the source versions used for testing. Run historical cases against their original dates. Keep them out of the live queue.

| Test | Pass condition |
| --- | --- |
| Deadline change | [Emma Wicker’s original bid](https://4.files.edl.io/1000/10/09/25/205412-0fc17b94-8fa2-4d36-b952-13869ef6f7a7.pdf#page=9) was due at 10 a.m. [Addendum A](https://4.files.edl.io/92e4/11/06/25/151356-64208e93-1743-4707-9d35-c1e4e2b33053.pdf) changes the reading to 1 p.m. Only [B](https://4.files.edl.io/dc5b/11/06/25/151444-c07e6957-11d7-44b0-bfca-12aaf3595699.pdf) changes submission to 1 p.m. on November 12, 2025. Update reminders once. |
| Hidden scope | Find [Royal High’s rigging](https://resources.finalsite.net/images/v1685437886/simivalleyusdorg/m4jdyygiehdy18nhfd52/5226145253378758545.pdf#page=5) in the base bid and drapes in alternate 1. Recognize [Temple Academy’s rigging](https://resources.finalsite.net/images/v1700251271/hlpschoolsorg/iw1rhhrgqi0sduff1qmy/Bid2023-2406-ADDENDUMNo2TempleAcademyPerformingArts.pdf#page=116) and flag [Addendum 4](https://resources.finalsite.net/images/v1703279660/hlpschoolsorg/xnrg8niahhzvwekrirsq/HLPUSD-PAC-Bid2023-2406-AddendumNo4.pdf#page=1) as an excerpt. |
| New evidence | [Boynton’s second addendum](https://4.files.edl.io/92f0/04/22/25/153236-05893bfb-4227-4825-ad30-524f48fc3bbd.pdf) expands the [license list](https://4.files.edl.io/c6ae/04/04/25/143149-e794ca77-ee39-426d-9f7f-37d010566c6e.pdf). Reopen a pass based on the old list. Keep [Compton theater](https://resources.finalsite.net/images/v1760991526/comptonk12caus/p990auuw6ump8qw7rsgr/RFQP26-002_CHSTheatreMgmt_ADDENDUM_NO2.pdf) separate from [janitorial](https://resources.finalsite.net/images/v1758147762/comptonk12caus/irv6f6fpkdqqlzezxutx/Bid-26-002Addendum1-RevisiontoProjectScheduleJanitorialServices.pdf#page=1) despite the shared number 26-002. |
| Resilience | Interrupt the run, replace a file at the same URL and repeat an unchanged check. Resume without duplicate work. Recheck the changed facts, reopen dependent decisions and send one alert per material change. |
| Authority | Pass every step of the manager replay. A second decision never activates policy. A missing fact, disputed rule or unavailable manager cannot grant approval. |

### Measure the live pilot

Proposed pilot size is ten districts over four weeks. Use a parallel manual log of the same boards and times. Count new notices, relevant jobs found and missed, false leads, late alerts and the share of relevant packets fully checked without help. Report blocked sources separately. Expand only after measuring access in the target territory.

The run receipt shows source checks and failures, files read or reused, conflicting or unsupported claims, retries, elapsed time, model usage, human minutes and rule versions. Compare total processing cost per screened job using recorded labor rates and known model costs. Label unknown costs.

Turn corrections into labeled tests. Replay last month’s cases before switching one clerk’s model. Prefer the least costly model that passes. In the test set, allow no missed critical dates, missed material changes or false eligibility claims. Report the sample size, overrides and interruptions per job alongside time saved.
