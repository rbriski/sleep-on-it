# Bid Deck 1.0.0 evaluation

On December 17, 2026, the historical packet run used the real signed-in model
and the original district PDF fixtures. The local baseline passed 13 of 17
checks. The first pass scored 14 of 17. After separating uncertain locations
from confirmed schools and refining the open-question instructions, we repeated
CABLING-1 and AV-3. The resulting set passed **15 of 17** under the unchanged
scorer. This combines saved results from the development run and two retests.
It measures the fixture set, not expected performance on a new district.

| Packet | Passed | Observation |
| --- | ---: | --- |
| AV | 2/3 | AV-3 has one direct power allocation question. The scorer also matched an alternate-work question because it searches citations along with the question. Review the evidence manually. |
| CLOCK | 3/3 | Distinguished bid submission from public opening. |
| LICENSE | 3/3 | Checked the changed license list and all eight documents. |
| ALT | 1/1 | Recovered the pipe grid in the base bid. |
| EXCERPT | 1/1 | Identified an incomplete addendum. |
| IDENTITY | 2/2 | Distinguished theater services from janitorial work. |
| RATES | 0/1 | The recommendation found no theater work in the readable material. The model placed that caveat in the scope list, which should have been empty. |
| CLARIFY | 1/1 | Passed the clarification checks. |
| CABLING | 1/1 | Counted 11 schools and raised the preschool location separately. |
| PARTIAL | 1/1 | Passed the partial-packet checks. |

Four conditions are outside the packet scorer. It cannot exercise notification
delivery, decision reopening, separation of reference files or creation of two
job records. Automated desktop and portfolio tests cover those mechanisms
separately. Confirm notifications on the target OS. Rewording an event can
trigger a fresh reminder even if the time stays the same.

The shared Checker's Bid Deck prompt passed all 24 synthetic claim and quote
pairs on each model size. Both accepted 12 supported claims and rejected 12
unsupported ones. This test measures support for a given claim. It cannot
detect facts that the Reader omitted.

The release source passed 216 automated tests using fake models. A Chromium
smoke test with the desktop host and bundled worker covered the fictional demo,
company setup, attached PDF, cited passage, decision, archive, restore and
manager unlock. Real sign-in and operating system integration require an
installed-app check.

See [setup and live checks](how-it-is-built.md) for the commands and limits.
