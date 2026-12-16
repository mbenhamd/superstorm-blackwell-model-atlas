# Choose queues by ownership and failure

Start with a fixed set of ingress lanes. Each lane owns its network connections and publishes normalized requests to its own single-producer, single-consumer (SPSC) ring. Only the replica coordinator consumes those rings. A tokenizer pool must return results to the owning lane or have separate return channels. Letting two tokenizer workers publish directly to one lane would invalidate the synchronization proof.

## Why fan-in changes progress

Consider a multi-producer, single-consumer (MPSC) ring that reserves ordered tickets, then publishes a contiguous tail. Producer A reserves ticket 10 and loses its CPU. Producer B finishes ticket 11. The consumer must wait for 10 to deliver FIFO order. B may also spin waiting to publish. DPDK documents this trade-off and alternative synchronization modes. The failure depends on the publication protocol. [H01](https://doc.dpdk.org/guides/prog_guide/ring_lib.html)

With per-lane rings the coordinator can still service B. It pays for polling empty lanes and gives up a single global FIFO order. Carry original arrival time and request identity into scheduling. Rotate the first lane and cap intake per visit. If each nonempty lane gets at least four entries per sweep, a request with 31 predecessors needs at most eight sweeps under continuous service. A wall-time bound also requires bounded sweep duration and available CPUs.

## Keep the process boundary explicit

Evaluate nonblocking Unix-domain sequenced packets as a Linux baseline for small rank descriptors. They preserve message boundaries and order. The C++ draft treats address independence for lock-free atomics as recommended practice. Qualify any shared-memory optimization against the actual OS and library. [H02](https://man7.org/linux/man-pages/man7/unix.7.html) [H03](https://eel.is/c++draft/atomics.lockfree)

Send version, epoch, unique issue, slot generation, phase, plan identity, rank, length and bounded payload or region ID with checked offset, length and generation. Check declared, actual and maximum lengths. Reject truncated payload or control messages before decoding even a plausible header. Bound retries to packets definitely unsent under backpressure. Keep draining inbound progress. Guard broken-pipe signaling. [A17](https://man7.org/linux/man-pages/man2/recvmsg.2.html) [A18](https://man7.org/linux/man-pages/man2/send.2.html) A successful send only means the transport accepted the message. Lose a peer after partial dispatch and the entire step becomes uncertain until reconciled.
