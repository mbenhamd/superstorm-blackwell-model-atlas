/** "As run" command rendering: recorded system config first, catalog fields as fallback, no secrets. */
import { describe, expect, test } from "bun:test";
import { createCatalogSnapshot } from "../src/domain/catalog.js";
import { asRunCommand, deploymentForExport, SGLANG_ARGS, VLLM_ARGS } from "../src/domain/serve-command.js";
import type { Deployment } from "../src/domain/types.js";

const snapshot = createCatalogSnapshot();
const qwen = (snapshot.configurations ?? []).find((item) => item.id === "qwen3.8-27b.bf16.vllm.v031.fi-bf16-kv") as Deployment;
const deepseek = (snapshot.configurations ?? []).find((item) => item.id === "deepseek-v4.1-flash-1017.native.sglang.tp4ep4") as Deployment;

describe("argument tables", () => {
  test("vLLM and SGLang flags follow their launch interfaces", () => {
    expect(VLLM_ARGS.find(([key]) => key === "tensor_parallel_size")?.[1]).toBe("--tensor-parallel-size");
    expect(VLLM_ARGS.find(([key]) => key === "enable_prefix_caching")?.[1]).toBe("--enable-prefix-caching");
    expect(SGLANG_ARGS.find(([key]) => key === "tensor_parallel_size")?.[1]).toBe("--tp-size");
    expect(SGLANG_ARGS.find(([key]) => key === "max_model_len")?.[1]).toBe("--context-length");
    expect(VLLM_ARGS.every(([, flag]) => flag.startsWith("--"))).toBe(true);
    expect(SGLANG_ARGS.every(([, flag]) => flag.startsWith("--"))).toBe(true);
  });
});

describe("vLLM rendering", () => {
  test("the recorded system config wins over catalog fallbacks", () => {
    const result = asRunCommand({
      runtime: "vLLM", exportHfId: "Qwen/Qwen3.8-27B", tensorParallel: 1, dataParallel: 1, contextCap: 32768,
      systemConfig: { model: "Qwen/Qwen3.8-27B", tensor_parallel_size: 2, max_model_len: 8192, gpu_memory_utilization: 0.9, enable_prefix_caching: true, dtype: "bfloat16" },
    });
    expect(result.runtime).toBe("vLLM");
    expect(result.lines[0]).toEqual(["vllm", "serve", "Qwen/Qwen3.8-27B"]);
    expect(result.lines).toContainEqual(["--tensor-parallel-size", "2"]);
    expect(result.lines).toContainEqual(["--max-model-len", "8192"]);
    expect(result.lines).toContainEqual(["--gpu-memory-utilization", "0.9"]);
    expect(result.lines).toContainEqual(["--enable-prefix-caching"]);
    expect(result.lines).toContainEqual(["--dtype", "bfloat16"]);
    expect(result.command).toContain("vllm serve Qwen/Qwen3.8-27B \\\n  --tensor-parallel-size 2");
    expect(result.lines).toContainEqual(["--data-parallel-size", "1"]);
  });

  test("catalog fallbacks fill TP, DP and context when the system config omits them", () => {
    const result = asRunCommand(qwen);
    expect(result.model).toBe(qwen.exportHfId);
    expect(result.lines).toContainEqual(["--tensor-parallel-size", String(qwen.tensorParallel)]);
    expect(result.lines).toContainEqual(["--max-model-len", String(qwen.contextCap)]);
  });

  test("extra arguments are rendered and sensitive names are omitted", () => {
    const result = asRunCommand({
      runtime: "vLLM", exportHfId: "org/model", systemConfig: {
        model: "org/model", tensor_parallel_size: 1,
        extra_args: { served_model_name: "alias", api_key: "do-not-render", password: "do-not-render", "max-num-seqs": 64, "enable-chunked-prefill": true },
      },
    });
    expect(result.lines).toContainEqual(["--served-model-name", "alias"]);
    expect(result.lines).toContainEqual(["--max-num-seqs", "64"]);
    expect(result.lines).toContainEqual(["--enable-chunked-prefill"]);
    expect(result.command).not.toContain("do-not-render");
    expect(result.command).not.toContain("api-key");
  });

  test("shell values are quoted only when necessary", () => {
    const result = asRunCommand({
      runtime: "vLLM", exportHfId: "org/model", systemConfig: { model: "org/model", extra_args: { "chat-template": "a b", "logits-processor": "it's" } },
    });
    expect(result.command).toContain("--chat-template 'a b'");
    expect(result.command).toContain("--logits-processor 'it'\\''s'");
  });

  test("quantization and speculative config are rendered once", () => {
    const result = asRunCommand({
      runtime: "vLLM", exportHfId: "org/model",
      systemConfig: { model: "org/model", quantization: "fp8", speculative_config: { method: "mtp", num_speculative_tokens: 2 } },
    });
    expect(result.lines).toContainEqual(["--quantization", "fp8"]);
    expect(result.lines).toContainEqual(["--speculative-config", '{"method":"mtp","num_speculative_tokens":2}']);
  });
});

describe("SGLang rendering", () => {
  test("the launch module and SGLang flag names are used", () => {
    const result = asRunCommand({
      runtime: "SGLang", exportHfId: "org/model",
      systemConfig: { model_path: "org/model", tensor_parallel_size: 4, max_model_len: 16384, gpu_memory_utilization: 0.85, enable_prefix_caching: true },
    });
    expect(result.lines[0]).toEqual(["python", "-m", "sglang.launch_server"]);
    expect(result.lines).toContainEqual(["--model-path", "org/model"]);
    expect(result.lines).toContainEqual(["--tp-size", "4"]);
    expect(result.lines).toContainEqual(["--context-length", "16384"]);
    expect(result.lines).toContainEqual(["--mem-fraction-static", "0.85"]);
    expect(result.lines).toContainEqual(["--enable-prefix-caching"]);
    expect(asRunCommand(deepseek).lines[0]).toEqual(["python", "-m", "sglang.launch_server"]);
  });
});

describe("export projection", () => {
  test("defaults are added without overwriting the recorded config", () => {
    const exported = deploymentForExport(qwen);
    expect(exported.runtime).toBe("vLLM");
    expect(exported.systemConfig.model).toBe(qwen.exportHfId);
    expect(exported.systemConfig.max_model_len).toBe(qwen.contextCap);
    expect(exported.systemConfig.tensor_parallel_size).toBe(qwen.tensorParallel);
    expect(exported.systemConfig).not.toHaveProperty("data_parallel_size");
  });
});
