#ifndef SR_HYBRID_FORMAL_ABI_INTEROP_H
#define SR_HYBRID_FORMAL_ABI_INTEROP_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#define SR_STATIC_CHECK static_assert
#define SR_ALIGNOF alignof
#else
#define SR_STATIC_CHECK _Static_assert
#define SR_ALIGNOF _Alignof
#endif

/* Hermetic C ABI interop handles allowing decoupled compute (sr_cuda/sr_hip)
   and collective (sr_nccl/sr_rccl) modules to share streams, per-consumer
   stream-retired events, IPC/RDMA fabric tokens, StateGroup descriptors and
   device grammar handles through sr_rank without exposing CUDA/HIP headers or
   C++ STL types. */

typedef struct sr_opaque_stream *sr_stream_t;
typedef struct sr_opaque_event *sr_event_t;
typedef uint64_t sr_consumer_id_t;

enum sr_mem_space_v1 {
    SR_MEM_HOST_PINNED = 1,
    SR_MEM_DEVICE_HBM = 2,
    SR_MEM_PEER_FABRIC = 3
};

enum sr_retention_kind_v1 {
    SR_STATE_TRUNCATABLE_HISTORY = 1,
    SR_STATE_RECURRENT_SNAPSHOT = 2
};

struct sr_fabric_token_v1 {
    uint32_t bytes;          /* must equal 64 */
    uint32_t mem_space;      /* sr_mem_space_v1 */
    uint64_t generation;     /* monotonic allocation generation */
    uint64_t byte_length;    /* validated extent */
    int32_t  ipc_fd;         /* POSIX memfd/dmabuf fd, or -1 if unused */
    uint32_t payload_bytes;  /* valid prefix of opaque_token <= 32 */
    uint8_t  opaque_token[32];
};

struct sr_state_group_v1 {
    uint32_t state_id;
    uint32_t producer_id;    /* producer-keyed sharing identity */
    uint32_t retention_kind; /* sr_retention_kind_v1 */
    uint32_t elem_bytes;
    uint32_t coord_stride;
    uint32_t swa_window;     /* 0 = no SWA window constraint */
};

struct sr_grammar_handle_v1 {
    uint64_t dfa_table_device_ptr; /* opaque device pointer; rank never parses JSON */
    uint32_t current_state_id;
    uint32_t speculative_depth;
    uint32_t max_states;
    uint32_t reserved;             /* must be 0 */
};

typedef int32_t (*sr_record_event_fn)(void *ctx, sr_stream_t stream, sr_event_t *out_event);
typedef int32_t (*sr_retire_event_fn)(void *ctx, sr_event_t event);
typedef int32_t (*sr_release_event_fn)(void *ctx, sr_event_t event);
typedef int32_t (*sr_register_fabric_fn)(void *ctx, void *ptr, uint64_t len,
                                         struct sr_fabric_token_v1 *out_token);
typedef int32_t (*sr_collective_wait_fn)(void *ctx, sr_stream_t stream,
                                         sr_event_t dep,
                                         const struct sr_fabric_token_v1 *token,
                                         sr_consumer_id_t *out_consumer);
typedef int32_t (*sr_retire_consumer_fn)(void *ctx, sr_event_t event,
                                         sr_consumer_id_t consumer);

struct sr_core_interop_v1 {
    uint32_t bytes;     /* must equal 64 */
    uint32_t reserved;  /* must be 0 */
    void *provider_ctx;
    sr_record_event_fn    record_event;
    sr_retire_event_fn    retire_event;
    sr_release_event_fn   release_event;
    sr_register_fabric_fn register_fabric;
    sr_collective_wait_fn collective_wait;
    sr_retire_consumer_fn retire_consumer;
};

SR_STATIC_CHECK(sizeof(struct sr_fabric_token_v1) == 64, "fabric token size");
SR_STATIC_CHECK(SR_ALIGNOF(struct sr_fabric_token_v1) == 8, "fabric token align");
SR_STATIC_CHECK(offsetof(struct sr_fabric_token_v1, generation) == 8, "fabric gen offset");
SR_STATIC_CHECK(offsetof(struct sr_fabric_token_v1, opaque_token) == 32, "fabric payload offset");

SR_STATIC_CHECK(sizeof(struct sr_state_group_v1) == 24, "state group size");
SR_STATIC_CHECK(SR_ALIGNOF(struct sr_state_group_v1) == 4, "state group align");

SR_STATIC_CHECK(sizeof(struct sr_grammar_handle_v1) == 24, "grammar handle size");
SR_STATIC_CHECK(SR_ALIGNOF(struct sr_grammar_handle_v1) == 8, "grammar handle align");

SR_STATIC_CHECK(sizeof(struct sr_core_interop_v1) == 64, "core interop table size");
SR_STATIC_CHECK(SR_ALIGNOF(struct sr_core_interop_v1) == 8, "core interop table align");

#ifdef __cplusplus
}
#endif

#endif
