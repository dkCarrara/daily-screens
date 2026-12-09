## Overall Recommendation
(you pick)

## Feedback / Raw Notes
Riley is a senior engineer at Packwell on a file-sync engine. Rewrote the chunking layer: uploads 38% smaller, CPU flat. Interested in Pied Piper because of the ratio-without-speed-loss claim, and skeptical of it.

## Recruiter Feedback
Interesting: Built a benchmark suite before changing anything, because nobody agreed on what "faster" meant.
Not interesting: Says "I rewrote" the chunking layer but did not say who reviewed or shipped it.
Unclear: How much of the 38% came from chunking and how much from the new entropy settings.

## Tell me about the most technically complex system you've designed or built.
A file-sync chunking layer. Rewrote it for smaller uploads at the same CPU cost. Used twelve fixed datasets to judge every change.
(+) Measured against a shared benchmark, not one machine.

## Tell me about a time you made something meaningfully faster or smaller. What did you measure?
Uploads 38% smaller with flat CPU. Measured on twelve datasets before merging.

## Tell me about a technical decision you reversed.
Built a custom entropy coder over three months, 2% better than the standard one. Recommended deleting it and using the library.
(+) Killed their own work with a number behind it.

## Compensation Expectations
Currently $180K base. Targeting $210K to $240K base.

## Candidate Location
Brooklyn, NY.

## Work Authorization
US citizen.
