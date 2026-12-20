# Bounded source reads

The direct CLI test reduced a fixed repeated source sample from 713 bytes to 64 bytes by selecting two symbols with zero context. The tool passed 4 boundary tests and rejects missing symbols, unsafe paths, symlinks, binary input and omitted ranges.

The six-pair model comparison did not pass the quality gate. The baseline had 6/6 full replays, 1,265,700 input tokens and 10,925 output tokens. The candidate had 3/6 full replays, 1,709,768 input tokens and 20,694 output tokens. The candidate failed because models rarely adopted the new command consistently. This is retained as a failed experiment and no efficiency claim is made from it.

The existing workflow changes remain in the working tree. No commit, release or local installation was made. Full repository verification is reported in the handoff record.

## Adoption follow-up

The first adoption candidate used a placeholder command and passed 3/6 replays. The second packet emitted the installed absolute source tool path and passed 5/6 replays. The quality gate still failed because one replay failed and total input and output remained above the fd5dc91 baseline. No source.mjs command appeared in the six latest command traces, so adoption is still unproven. The fixed direct CLI reduction remains 713 bytes to 64 bytes.
