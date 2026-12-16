# The speculative commit example

For adaptive width, use the [proposal-selection counterexample](../../../research/frontier/verification.md) and the [interior rollback test](../../../research/frontier/recurrent.md).

Separate three lengths per sequence. Materialized length counts tokens whose state is available. Committed length counts irrevocably selected tokens, including a sampled token that may still need a forward. Sent length records output handed to the adapter. Keep prompt offsets explicit when comparing these counters. Publish only a common prefix that is both committed and materialized across all required groups.

## Target-distributed sampling

At a given prefix let target probabilities be (0.50, 0.30, 0.20) and proposal probabilities (0.20, 0.50, 0.30). Use the normalized distributions after applying the promised filters and grammar. For a draw from the proposal, accept with probability min(1, P_target / P_proposal). If rejected, sample the normalized positive residual. [A12](https://arxiv.org/abs/2302.01318)

| Token | Unconditional accepted mass | Residual mass |
| --- | --- | --- |
| A | 0.20 | 0.30 |
| B | 0.30 | 0 |
| C | 0.20 | 0 |

Accepted mass totals 0.70. Every rejection produces A, adding exactly 0.30. Drawing from the target again after rejection would produce (0.35, 0.39, 0.26) overall. A superficially reasonable fallback biases the distribution. A valid proposal cannot draw an event with zero proposal probability. Reject nonfinite or inconsistent proposal metadata. Handle equality of distributions without normalizing a zero residual.

## Transaction over state groups

Validate each token against the corresponding prefix. Keep tentative attention, convolution, recurrent records, grammar, RNG and stop matcher private. On rejection restore the last accepted boundary and record the replacement token as pending materialization where required. On full acceptance account for any bonus token under the chosen algorithm. An earlier stop or output limit cuts the visible and reusable ranges.

Key draws by request, logical position, purpose and logical proposal number. A retry of the identical transaction reuses its recorded draw and decision even when the issue ID changes. A genuinely new proposal advances the logical number. Otherwise outcome-dependent retries can bias samples. Reproducibility within an algorithm is distinct from equality of sampled sequences across different algorithms. Verify greedy controls, exhaust small probability fixtures, and test empirical distributions plus task success after long chains of speculative accepts and rollbacks.
