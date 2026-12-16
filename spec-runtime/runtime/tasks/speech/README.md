[Home](../../../README.md) · [Design](../../../architecture/routes.md) · [Speech engine and research review](../../../research/engines/speech.md)

# Speech recognition has two independent kinds of progress

An encoder may consume a second of silence without producing text. A transducer may produce several symbols at the same acoustic frame. A partial transcript can change even after input has been consumed irrevocably. Use separate input, inference and publication positions. Schedule by the cost and due time of the next legal action.

This is a proposed transcription contract. The following public checkpoints exercise distinct obligations. They extend the design study beyond the supplied text inventory. None has passed a device qualification here.

## Four recipes that expose the minimum interface

| Candidate and primary artifacts | First profile to reproduce | Distinction the reader must preserve |
| --- | --- | --- |
| [openai/whisper-large-v3-turbo](https://huggingface.co/openai/whisper-large-v3-turbo/blob/41f01f3fe87f28c78e2fbf8b568835947dd65ed9/config.json) · [processor](https://huggingface.co/openai/whisper-large-v3-turbo/blob/41f01f3fe87f28c78e2fbf8b568835947dd65ed9/preprocessor_config.json) · [generation](https://huggingface.co/openai/whisper-large-v3-turbo/blob/41f01f3fe87f28c78e2fbf8b568835947dd65ed9/generation_config.json) | Offline, explicit language, greedy transcription of one window, with separate segment-timestamp and plain modes | 128 mel bins, 3,000 feature frames, 1,500 encoder positions, 32 encoder and four decoder layers. Maximum 448 target positions includes the decoder prefix. |
| [facebook/wav2vec2-base-960h](https://huggingface.co/facebook/wav2vec2-base-960h/blob/22aad52d435eb6dbaf354bdad9b0da84ce7d6156/config.json) · [processor](https://huggingface.co/facebook/wav2vec2-base-960h/blob/22aad52d435eb6dbaf354bdad9b0da84ce7d6156/preprocessor_config.json) | Offline English, normalized 16 kHz waveform, CTC best path | Strided waveform convolutions, group normalization, bidirectional context, 32 logits per frame. Validate blank against vocabulary, configured pad ID and reference loss. |
| [nvidia/nemotron-speech-streaming-en-0.6b](https://huggingface.co/nvidia/nemotron-speech-streaming-en-0.6b/blob/ebe59e5a817142986528bbbee5dba8db7b38ed50/config.json) · [processor](https://huggingface.co/nvidia/nemotron-speech-streaming-en-0.6b/blob/ebe59e5a817142986528bbbee5dba8db7b38ed50/processor_config.json) | Streaming English, cache-aware FastConformer with greedy recurrent neural network transducer (RNN-T) | Subsampling factor eight, blank 1,024, padding zero, two predictor layers, ten-symbol guard. Right context chosen once from {0, 1, 6, 13}. |
| [nvidia/parakeet-tdt-0.6b-v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3/blob/541d1f99c6b0c3cd0b11a95167540bb8edefd82b/config.json) | Offline token-and-duration transducer (TDT) as an extension test | Separate token and duration decisions, blank 8,192 and duration values {0, 1, 2, 3, 4}. No streaming claim follows from sharing a predictor. |

Start each reader with one immutable export. Verify weight index, tensor roles, shapes, vocabulary, special IDs, processor parameters, generation overrides, license and reference code at preparation time. Keep a distinct manifest for each converted export. A matching model name or encoder cannot authorize a different decoder. These are configuration observations and candidate revisions. Recheck all bytes against a locked artifact manifest before compilation.

## Where the first C++ changes belong

These are proposed paths within the [existing record boundaries](../../../architecture/concepts.md). A task describes I/O and completion. A model describes the mathematical transformations. A rank sees checked operations and storage.

| Prospective path | Responsibility and test seam |
| --- | --- |
| `adapters/audio/ingress.cpp`, `processors/audio/{resampler,stft,mel}.cpp` | Decode bounded input, then implement the named channel mix, sample conversion, rate, filter, window, centering, log floor, normalization and tail policy. Compare impulse, silence and random partitions at each intermediate. |
| `models/<family>/read/` and `models/<family>/recipe/` | Map Whisper, Wav2Vec2, Nemotron and Parakeet exports to versioned `ModelSpec` operations and named state. Keep waveform convolution, feature projection, cross-attention, CTC projection and predictor/joint transformations independently testable. |
| `tasks/speech/audio.hpp` and `tasks/speech/{transcription,alignment}.cpp` | Define strong coordinates, reference transition rules and the `TaskSpec` for one output profile. Enumerate legal next actions, endpoint behavior and optional alignment. |
| `tasks/speech/{acoustic,transcript}.cpp` | Describe versioned signal state and validate transcript events. The common state layer holds leases and the parent owner publishes. Reuse [leases](../../lib/state/lease.md), [issue](../../lib/replica/issue-protocol.md) and [backpressure](../../lib/replica/backpressure.md). |
| `lib/plan/audio_regions.cpp`, `providers/{cuda,hip}/audio/` | Bind alternatives for each qualified region. Compare a staged reference to fused and packed paths under the same `BatchContract`. Keep audio codecs and protocol formatting outside rank images. |
| `tests/conformance/speech/`, `bench/speech/` | Replay identical input manifests, chunk boundaries, termination and cancellation traces against an independent reference, then compare full-service cost and quality. |

## A boundary that can actually resume

Use strong integer types for `SourceSample` per channel, `ModelSample`, `FeatureFrame`, `EncoderFrame`, `SymbolOrdinal` and `Revision`. All intervals are half-open. Reject overflow in offset plus extent, channel multiplication, byte conversion, resampling and workspace queries before allocating. Bind sample rate, channel policy, initial presentation time and stream generation at open. Represent gaps explicitly. Reject a discontinuity or begin a new segment with a recorded reset. Never infer silence from a late packet.

Each `WorkItem` binds the segment and predecessor generation, input **read span**, **newly consumed span**, real coverage, physical padded extent, destination capacity, deadline and one bounded action. Audio read for context may overlap two actions. Only newly consumed samples advance the stream. Map positions to source time using the cumulative rational rate, resampler phase and filter delay. Rounding milliseconds per packet drifts. For example, 441 packets of 100 samples at 44.1 kHz are exactly one second. Independently flooring the 16 kHz conversion emits 15,876 samples, losing 124.

The boundary includes every still-live dependency below. Record the **encoded-through** position separately from the **decoded-through** position. Reclaim a buffered encoder row only after every consumer and any replay dependency have retired.

| Owner | Minimum continuation evidence |
| --- | --- |
| Processor | Next source position, retained filter history and phase, pending preemphasis sample, spectral overlap, normalization scope, feature index, final-padding state. For utterance normalization, retain the utterance or an equivalent replay source. |
| Encoder | First or subsequent chunk, right context, per-layer convolution tails and attention history, subsampler phase, valid lengths and retained output range, all from the same generation. |
| Decoder | Whisper cross-memory identity plus branch-local self state and prefix. CTC last raw label and absolute frame offset. RNN-T predictor projection, hidden and cell states, frame, symbols already emitted there, blank run and any pending predictor update. |
| Publisher | Segment, last committed stable units, replaceable suffix, tokenizer continuation, alignment provenance, revision and terminal status. Preserve endpoint detector state and once-only flush receipt. |

A packet retry with the same sequence and digest may replay its receipt. A conflicting duplicate fails. On rank failure, rebuild from a coherent checkpoint and replay retained input with publication suppressed through the accepted revision. Without such coverage fail the segment explicitly. Cancellation closes admission and delivery, fences late receipts by generation, and waits for [final-use evidence](../../lib/state/last-use.md) before reusing memory.

## Three different ways to finish a step

### Whisper with an immutable encoder window

One 30-second input at 16 kHz occupies 480,000 samples. Extract the pinned 400-point transform at 160-sample hops with the specified mel transform and normalization. Keep true duration even when padding to the model window. Qualify short audio using the reference padding and attention behavior. Do not remove padded keys merely because the source ends early.

Compute the encoder once per window. If every decoder layer stores two projections of width 1,280 for each encoder position at two bytes per scalar, cross-attention storage is **30,720,000 bytes** per window before allocator rounding, sharding, workspace or decoder self state. Share immutable projections across beams for the same window and recipe. Advancing to new audio invalidates them. Price the alternative of retaining encoder outputs and rematerializing projections.

Use the [constrained decoder](../../lib/replica/decode-contract.md) with the checkpoint’s language/task prefix, suppressions, timestamp pairing and end rule. A timestamp ID refers to a local 20 ms grid for this profile. Add the window’s original source offset. An out-of-range or malformed pair cannot become a verified word boundary. End on EOS or explicitly report a length limit. A complete window ends the request only if the input is exhausted. For longer audio, qualify sequential timestamp-driven seek and independent chunk stitching as separate profiles with a progress bound, duplicate policy and a seam-specific word error test.

### CTC on an immutable logit sequence

Choose a label for each valid frame under a fixed tie rule. Append a nonblank only when it differs from the preceding **raw** label. Update that predecessor on blanks too. Record the frame where a run begins. End on final valid frame and input exhaustion. A lexicon or prefix beam requires separate blank and nonblank prefix masses and language-model state. Greedy confidence is not a sequence posterior.

**Finite test performed.** Enumerate all 2,187 seven-frame sequences over blank, A and B. Try all six interior cuts. Compare ordered pairs of emitted symbol and absolute onset frame against one uninterrupted collapse. At each cut, initialize the second pass with the indicated predecessor. No acoustic model was invoked.

| State at cut | Disagreements in 13,122 comparisons | Small witness |
| --- | --- | --- |
| Last raw label | 0 | Both repeat cases pass |
| Reset to blank | 2,916 | `A / A` becomes AA |
| Last emitted symbol, default blank | 1,094 | `A blank / A` becomes A |

This establishes a carry rule for fixed logits. It does not establish a streaming Wav2Vec2 encoder. Applying the [valid-convolution length rule](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/wav2vec2/modeling_wav2vec2.py#L949-L967) to the seven layers gives receptive field 400 samples and stride 320. One second yields 49 frames. Two independent 8,000-sample halves yield 24 + 24 and lose the window [7,680, 8,080). Retaining convolution history alone still leaves [normalization](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/wav2vec2/modeling_wav2vec2.py#L306-L330) and contextual attention unresolved. Use unpadded single-utterance references and gate any mixed-length batch on equivalence.

### RNN-T with bounded progress, then TDT

For the selected Nemotron export, bind a [first and subsequent chunk rule](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/nemotron_asr_streaming/generation_nemotron_asr_streaming.py#L104-L138) and the [processor’s sample geometry](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/nemotron_asr_streaming/processing_nemotron_asr_streaming.py#L243-L309). At right context six, the first chunk requires 49 mel frames and subsequent chunks require 56. The helper reads 7,880 samples first and 9,360 samples thereafter. The steady advance is only 8,960 new samples, or 560 ms. A scheduler charging every read as new audio drifts by 25 ms per steady chunk.

For the centered reference grid, the next uncentered read begins at `49 × 160 − 512 / 2 = 7,584`. Subsequent reads start 8,960 samples apart. The startup transition differs from steady state.

| Read | Model-rate samples read | Overlap | Newly consumed span | New samples |
| --- | --- | --- | --- | --- |
| First | [0, 7,880) | 0 | [0, 7,880) | 7,880 |
| Second | [7,584, 16,944) | 296 | [7,880, 16,944) | 9,064 |
| Third | [16,544, 25,904) | 400 | [16,944, 25,904) | 8,960 |

Checked by applying the sample formulas to three successive reads. Subtracting a fixed 400 at startup undercounts the second advance by **104 samples**. The next source offset would be 6.5 ms early at 16 kHz. Map these positions back through the resampler for any other source rate.

Right context zero exposes an edge case where the second read starts at −96 on this grid. Represent left padding explicitly before converting to an unsigned offset. Compare features at this seam. Test the [last-chunk pad after preemphasis](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/nemotron_asr_streaming/feature_extraction_nemotron_asr_streaming.py#L245-L275) separately from padding mel rows to the required input shape. Record which rows the reference decodes and what real audio they cover. Artificial context cannot extend the reported source duration.

For each eligible encoder frame, score the joint against the current predictor output. A blank advances one frame and resets the symbol count. An ordinary symbol updates the predictor and can leave the frame unchanged. The [reference count guard](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/parakeet/generation_parakeet.py#L128-L161) advances after ten consecutive symbols in this configuration. The [predictor](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/nemotron_asr_streaming/modeling_nemotron_asr_streaming.py#L1070-L1099) has a distinct initialization path. An initialized blank row must retain its state even when a neighboring row emits. At a work quantum boundary preserve the count and pending update. A scheduling yield cannot simulate a blank.

A fixed trace `A, B, blank` from one frame emits both A and B, consumes one frame and makes two post-initialization predictor updates. A one-symbol-per-frame loop fails this fixture. For [TDT](https://github.com/huggingface/transformers/blob/8150728afe79d154eff0bad4a380b57abd062a3f/src/transformers/models/parakeet/generation_parakeet.py#L275-L302), separate token and duration maxima. This checkpoint’s duration indices equal their values. A nonblank can advance by three or stay in place. A zero-duration blank advances by one. Apply a total expansion bound with explicit truncation for a stream of zero-duration nonblanks. The RNN-T count guard would change this law.

## What can be batched and what can be published

Group work by compatible action, recipe and processor revision, shape and mask law, state layout, initialization mode, precision, output obligations and bounded resource use. A `BatchContract` can admit differing lengths only when convolution halos, reductions, attention and scatter respect row boundaries. Inactive rows advance neither clocks nor predictor state. Use [stable rows](../../lib/rank/persistent-rows.md) and per-row valid lengths. Budget feature bytes, encoder frames, retained cross memory, predictor expansions and event credits separately. A short silence may cost many encoder rows and zero text tokens.

Keep endpoint suggestion, explicit input close and successful drain distinct. Stop consuming a segment at its accepted endpoint. Assign later samples to a new segment or reject them by profile. Drain feature tail, encoder right context, decoder and rendering once. A blank, a pause in network delivery and exhaustion of one encoder chunk are each insufficient to finalize a stream.

Use `ResultEvent` payloads scoped to stream generation and segment. Each edit references its base revision, replaces a suffix beginning at a published unit ordinal and carries the new stable prefix length. Reject stale bases, replacement before the stable prefix, broken Unicode boundaries and regressing stable lengths. For example, after provisional “we can” with only “we ” stable, a suffix replacement may yield “we can’t”. After committing “we can ” including its space, that edit is illegal. Finalize once per segment. An append-only client receives only committed units. Slow clients may coalesce unpublished partials against the last delivered base. Never skip a commit or terminal event.

Label event time, source coverage, model timestamp, emission frame and forced alignment separately. Timestamp precision follows the selected evidence. A token emitted at an encoder frame does not establish its acoustic start and end. Reject requested word timings without a qualified aligner. The [evaluation plan](../../../research/engines/speech.md) distinguishes first partial, immutable commit, endpoint and end-to-end response.
