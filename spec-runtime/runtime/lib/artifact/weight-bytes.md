# From weight bytes to live objects

The loader must establish three independent properties before using a typed fast path. The file range exists, the C++ access is valid, and the encoding has the intended numerical meaning. A matching tensor byte count establishes only part of the first.

## Decode scalar metadata without struct overlays

Keep input as bytes under a mapping owner. For an eight-byte little-endian field, first verify that the offset fits and eight bytes remain. Assemble the value into a fixed-width unsigned integer or copy all bytes into an existing integer object and normalize endianness. Validate the numeric range before converting to the model's index type. Forbid persisted native pointers, implicit struct padding and compiler-specific bit fields.

`std::bit_cast` requires equal sizes and trivially copyable types. Under the C++23 rules an invalid destination value representation can make the operation undefined. Validate flag encodings as integers before producing a Boolean. Keep FP8 payloads as bytes until the exact format is known. A byte swap changes order, never scale or quantization semantics. [C14](https://timsong-cpp.github.io/cppwp/n4950/bit)

In Safetensors, `data_offsets` are a half-open interval relative to the data buffer after the length and header. Check the header length against the file before adding its base. Validate the ordered offsets, exact payload size from the checked shape and encoding, complete buffer coverage, unique names and any shared data policy. Charge scale tensors separately. Reject conflicting shard maps before starting any transfer. [A27](https://github.com/huggingface/safetensors)

## Zero-copy loading has a proof obligation

`std::start_lifetime_as` requires a suitable implicit-lifetime type, reachable allocated storage and correct alignment. A platform mapping needs its own documented storage and lifetime guarantees. Linux documents a possible SIGBUS after backing-file truncation. A read-only PVC does not prevent another writer changing the same file. Pin immutable generations through every transfer or first verify an independent stable copy. [A21](https://man7.org/linux/man-pages/man2/mmap.2.html) When that proof is missing, copy into owned typed storage or transfer raw bytes to a qualified decoder. A reinterpretation alone supplies none of those guarantees. [C13](https://timsong-cpp.github.io/cppwp/n4950/memory)

An allocator returning a 256-byte-aligned base does not make a view starting 24 bytes later 16-byte aligned. Even with an aligned first row, a 72-byte row stride alternates alignment modulo 16. Validate the effective start, every relevant stride and tail width before selecting vector loads. `std::assume_aligned` consumes an existing guarantee. Use its returned pointer only inside that branch. [C13](https://timsong-cpp.github.io/cppwp/n4950/memory)

**Qualification.** Exercise truncated tails, misaligned starts, odd packed rows and nonfinite scale values. Compare scalar and fast decoding over identical bytes. Keep the mapping and staging allocation alive until every asynchronous reader is finished.
